import {
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { PDFDocument, rgb } from 'pdf-lib';

// ─────────────────────────────────────────────────────────────
// Type-safe interfaces matching pdfjs-dist text-layer output
// ─────────────────────────────────────────────────────────────

/** Single text item returned by page.getTextContent() */
interface PdfJsTextItem {
  /** The actual text string (may be a fragment of the full anchor) */
  str: string;
  /** 6-element affine transform [scaleX, skewX, skewY, scaleY, translateX, translateY] */
  transform: [number, number, number, number, number, number];
  /** Width of the rendered text in default user-space units */
  width: number;
  /** Height of the rendered text in default user-space units */
  height: number;
  /** Whether the item ends with a line-break */
  hasEOL?: boolean;
}

/** Marked-content span (non-text) returned by page.getTextContent() */
interface PdfJsTextMarkedContent {
  type: string;
  id?: string;
}

/** Full text-content object returned by page.getTextContent() */
interface PdfJsTextContent {
  items: (PdfJsTextItem | PdfJsTextMarkedContent)[];
}

/** Viewport returned by page.getViewport() */
interface PdfJsViewport {
  width: number;
  height: number;
}

/** Page proxy returned by pdfDocument.getPage() */
interface PdfJsPageProxy {
  getTextContent(): Promise<PdfJsTextContent>;
  getViewport(params: { scale: number }): PdfJsViewport;
}

/** PDF document proxy returned by getDocument().promise */
interface PdfJsDocumentProxy {
  numPages: number;
  getPage(pageNumber: number): Promise<PdfJsPageProxy>;
  destroy(): Promise<void>;
}

// ─────────────────────────────────────────────────────────────
// Internal character record — one per glyph in the page stream
// ─────────────────────────────────────────────────────────────

interface CharRecord {
  /** The single character */
  char: string;
  /** X position in PDF user-space (bottom-left origin) */
  x: number;
  /** Y position in PDF user-space (bottom-left origin) */
  y: number;
  /** Estimated width of this individual character */
  width: number;
  /** Height derived from the transform matrix */
  height: number;
}

// ─────────────────────────────────────────────────────────────
// Public anchor position interface (unchanged contract)
// ─────────────────────────────────────────────────────────────

export interface AnchorPosition {
  /** Zero-based page index */
  pageIndex: number;
  /** One-based page number (matches pdf-lib convention) */
  page: number;
  /** X coordinate — bottom-left origin, PDF user-space units */
  x: number;
  /** Y coordinate — bottom-left origin, PDF user-space units */
  y: number;
  /** Width of the padded signature bounding box */
  width: number;
  /** Height of the padded signature bounding box */
  height: number;
}

// ─────────────────────────────────────────────────────────────
// Padding applied around the raw anchor text bounding box
// to produce a comfortably-sized signature placement area.
// ─────────────────────────────────────────────────────────────

const PADDING_X = 20;
const PADDING_Y = 10;

// Minimum dimensions to guarantee the signature image has
// enough space even when anchor text is extremely small
// (e.g. font-size 0.1pt).
const MIN_SIGNATURE_WIDTH = 140;
const MIN_SIGNATURE_HEIGHT = 60;

@Injectable()
export class PdfAnchorLocatorService {
  // ───────── pdfjs lazy-loading (ESM in CJS host) ─────────

  /** Cached pdfjs module promise — loaded exactly once */
  private pdfjsPromise: Promise<
    typeof import('pdfjs-dist/legacy/build/pdf.mjs')
  > | null = null;

  /**
   * Dynamically import pdfjs-dist legacy build.
   * Workers are disabled — all parsing runs on the main thread
   * which is fine for server-side usage.
   */
  private async getPdfJs(): Promise<
    typeof import('pdfjs-dist/legacy/build/pdf.mjs')
  > {
    if (!this.pdfjsPromise) {
      this.pdfjsPromise = import('pdfjs-dist/legacy/build/pdf.mjs');
    }
    return this.pdfjsPromise;
  }

  // ═══════════════════════════════════════════════════════════
  // PUBLIC API  (contract unchanged — no callers need editing)
  // ═══════════════════════════════════════════════════════════

  /**
   * Scan the entire PDF and return a map of slotKey → AnchorPosition
   * for every [[SIGN:<slotKey>]] marker found in the text layer.
   *
   * Handles:
   *  • Fragmented text items (anchor split across multiple items)
   *  • Viewport / transform matrix normalization
   *  • Padding to produce a usable signature bounding box
   */
  async findAnchorPositions(
    pdfBuffer: Uint8Array,
  ): Promise<Map<string, AnchorPosition>> {
    let pdfDocument: PdfJsDocumentProxy | null = null;

    try {
      const pdfjsLib = await this.getPdfJs();

      // Load PDF with workers disabled to avoid
      // "Cannot transfer object of unsupported type" errors in Node.
      const loadingTask = pdfjsLib.getDocument({
        data: new Uint8Array(pdfBuffer), // defensive copy avoids transfer issues
        useWorkerFetch: false,
        isEvalSupported: false,
        useSystemFonts: true,
        disableFontFace: true,
      });

      pdfDocument =
        (await loadingTask.promise) as unknown as PdfJsDocumentProxy;
      const anchors = new Map<string, AnchorPosition>();

      // Scan every page sequentially
      for (let pageNum = 1; pageNum <= pdfDocument.numPages; pageNum++) {
        const page = await pdfDocument.getPage(pageNum);
        const pageAnchors = await this.extractAnchorsFromPage(
          page,
          pageNum - 1,
        );

        for (const [slotKey, position] of pageAnchors) {
          anchors.set(slotKey, position);
        }
      }

      return anchors;
    } catch (error) {
      // Re-throw NestJS HTTP exceptions as-is
      if (
        error instanceof NotFoundException ||
        error instanceof InternalServerErrorException
      ) {
        throw error;
      }
      throw new InternalServerErrorException(
        `Failed to locate anchor positions: ${
          error instanceof Error ? error.message : 'Unknown error'
        }`,
      );
    } finally {
      // Always release pdfjs resources
      if (pdfDocument) {
        try {
          await pdfDocument.destroy();
        } catch {
          // Swallow destroy errors — non-critical
        }
      }
    }
  }

  /**
   * Check if a specific anchor marker exists in the PDF.
   */
  async hasAnchor(pdfBuffer: Uint8Array, slotKey: string): Promise<boolean> {
    const anchors = await this.findAnchorPositions(pdfBuffer);
    return anchors.has(slotKey);
  }

  /**
   * Return the anchor position for a single slotKey or throw.
   */
  async getAnchorPosition(
    pdfBuffer: Uint8Array,
    slotKey: string,
  ): Promise<AnchorPosition> {
    const anchors = await this.findAnchorPositions(pdfBuffer);
    const position = anchors.get(slotKey);

    if (!position) {
      throw new NotFoundException(
        `SIGNATURE_ANCHOR_NOT_FOUND: Anchor '${slotKey}' not found in PDF.`,
      );
    }

    return position;
  }

  /**
   * Validate that ALL required anchors exist in the PDF.
   * Throws NotFoundException listing every missing key.
   */
  async validateRequiredAnchors(
    pdfBuffer: Uint8Array,
    requiredSlotKeys: string[],
  ): Promise<void> {
    const anchors = await this.findAnchorPositions(pdfBuffer);
    const missing = requiredSlotKeys.filter((k) => !anchors.has(k));

    if (missing.length > 0) {
      throw new NotFoundException(
        `Missing required signature anchors in PDF: ${missing.join(', ')}`,
      );
    }
  }

  /**
   * Return all detected anchors as an array (convenience wrapper).
   */
  async getAllAnchors(
    pdfBuffer: Uint8Array,
  ): Promise<Array<{ slotKey: string; position: AnchorPosition }>> {
    const anchors = await this.findAnchorPositions(pdfBuffer);
    return Array.from(anchors.entries()).map(([slotKey, position]) => ({
      slotKey,
      position,
    }));
  }

  /**
   * Draw coloured debug rectangles around every detected anchor.
   * Uses pdf-lib so the output PDF can be visually inspected.
   *
   * @param pdfBuffer - original PDF bytes
   * @returns PDF bytes with debug rectangles drawn
   */
  async drawAnchorDebugBoxes(pdfBuffer: Uint8Array): Promise<Uint8Array> {
    const anchors = await this.findAnchorPositions(pdfBuffer);

    const pdfDoc = await PDFDocument.load(pdfBuffer);
    const pages = pdfDoc.getPages();

    for (const [slotKey, pos] of anchors) {
      const page = pages[pos.pageIndex];
      if (!page) continue;

      // Alternate colours for visual distinction
      const hue =
        anchors.size > 1
          ? [...anchors.keys()].indexOf(slotKey) / anchors.size
          : 0;
      const r = Math.abs(Math.sin(hue * Math.PI * 2));
      const g = Math.abs(Math.sin((hue + 0.33) * Math.PI * 2));
      const b = Math.abs(Math.sin((hue + 0.66) * Math.PI * 2));

      page.drawRectangle({
        x: pos.x,
        y: pos.y,
        width: pos.width,
        height: pos.height,
        borderColor: rgb(r, g, b),
        borderWidth: 1.5,
        opacity: 0.6,
      });
    }

    return await pdfDoc.save();
  }

  // ═══════════════════════════════════════════════════════════
  // PRIVATE — character-level anchor detection
  // ═══════════════════════════════════════════════════════════

  /**
   * Extract all [[SIGN:…]] anchors from a single page.
   *
   * Algorithm:
   *   1. Read every TextItem from the page's text layer.
   *   2. Decompose each TextItem into individual CharRecords,
   *      using the affine transform to compute bottom-left (x, y)
   *      and approximate per-character width.
   *   3. Concatenate all characters into a contiguous string buffer
   *      so that anchors split across multiple TextItems are still found.
   *   4. Run the global anchor regex over the buffer.
   *   5. For each match, collect the CharRecords spanning
   *      [startIndex … endIndex) and compute a tight bounding box.
   *   6. Expand the bounding box with padding so a signature image
   *      fits comfortably.
   */
  private async extractAnchorsFromPage(
    page: PdfJsPageProxy,
    pageIndex: number,
  ): Promise<Map<string, AnchorPosition>> {
    const anchors = new Map<string, AnchorPosition>();

    try {
      // STEP 2 — obtain viewport (scale=1 gives raw user-space coords)
      const _viewport: PdfJsViewport = page.getViewport({ scale: 1 });
      void _viewport; // kept for future viewport-dependent transforms

      // STEP 3 — read text content
      const textContent: PdfJsTextContent = await page.getTextContent();

      // STEP 4 — build character stream with positions
      const charStream: CharRecord[] = [];

      for (const item of textContent.items) {
        if (!this.isTextItem(item)) continue;

        const text = item.str;
        if (text.length === 0) continue;

        // Affine transform: [scaleX, skewX, skewY, scaleY, translateX, translateY]
        const [a, , , d, e, f] = item.transform;

        // Base position of the text item (bottom-left origin)
        const baseX = e;
        const baseY = f;

        // Character height derived from the vertical scale component
        const charHeight = Math.abs(d);

        // Per-character width estimate:
        // item.width is the total rendered width of the string.
        // Distribute evenly across characters as a reasonable approximation;
        // pdfjs does not expose per-glyph advance widths.
        const totalWidth = Math.abs(item.width);
        const perCharWidth =
          text.length > 0 ? totalWidth / text.length : totalWidth;

        // Scale factor from the horizontal component of the transform
        const scaleX = Math.abs(a) || 1;

        for (let i = 0; i < text.length; i++) {
          charStream.push({
            char: text[i],
            x: baseX + i * perCharWidth * (a < 0 ? -1 : 1),
            y: baseY,
            width: perCharWidth * scaleX,
            height: charHeight,
          });
        }
      }

      // STEP 5 — join characters into a searchable string buffer
      const textBuffer = charStream.map((c) => c.char).join('');

      // Global regex to find ALL anchor markers
      const anchorRegex = /\[\[SIGN:([^\]]+)\]\]/g;
      let match: RegExpExecArray | null;

      while ((match = anchorRegex.exec(textBuffer)) !== null) {
        const slotKey = match[1];
        const startIdx = match.index;
        const endIdx = match.index + match[0].length;

        // STEP 6 — compute tight bounding box from matched characters
        const matchedChars = charStream.slice(startIdx, endIdx);

        if (matchedChars.length === 0) continue;

        let minX = Number.POSITIVE_INFINITY;
        let minY = Number.POSITIVE_INFINITY;
        let maxX = Number.NEGATIVE_INFINITY;
        let maxY = Number.NEGATIVE_INFINITY;

        for (const ch of matchedChars) {
          if (ch.x < minX) minX = ch.x;
          if (ch.y < minY) minY = ch.y;
          if (ch.x + ch.width > maxX) maxX = ch.x + ch.width;
          if (ch.y + ch.height > maxY) maxY = ch.y + ch.height;
        }

        const anchorWidth = maxX - minX;
        const anchorHeight = maxY - minY;

        // STEP 7 — expand to a usable signature box
        const paddedWidth = Math.max(
          anchorWidth + PADDING_X * 2,
          MIN_SIGNATURE_WIDTH,
        );
        const paddedHeight = Math.max(
          anchorHeight + PADDING_Y * 2,
          MIN_SIGNATURE_HEIGHT,
        );

        // Centre the padded box on the original anchor centre
        const centrX = minX + anchorWidth / 2;
        const centrY = minY + anchorHeight / 2;

        const finalX = centrX - paddedWidth / 2;
        const finalY = centrY - paddedHeight / 2;

        // STEP 8+9 — store with 1-based page number
        anchors.set(slotKey, {
          pageIndex,
          page: pageIndex + 1,
          x: Math.round(finalX * 100) / 100,
          y: Math.round(finalY * 100) / 100,
          width: Math.round(paddedWidth * 100) / 100,
          height: Math.round(paddedHeight * 100) / 100,
        });
      }
    } catch (error) {
      if (
        error instanceof NotFoundException ||
        error instanceof InternalServerErrorException
      ) {
        throw error;
      }
      throw new InternalServerErrorException(
        `Failed to extract anchors from page ${pageIndex + 1}: ${
          error instanceof Error ? error.message : 'Unknown error'
        }`,
      );
    }

    return anchors;
  }

  // ───────── type guard ─────────

  /**
   * Type guard distinguishing PdfJsTextItem from PdfJsTextMarkedContent.
   * TextItems always have `str` (string) and `transform` (number[]).
   */
  private isTextItem(
    item: PdfJsTextItem | PdfJsTextMarkedContent,
  ): item is PdfJsTextItem {
    return (
      typeof item === 'object' &&
      item !== null &&
      'str' in item &&
      typeof item.str === 'string' &&
      'transform' in item &&
      Array.isArray(item.transform)
    );
  }
}
