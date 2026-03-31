import {
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { PDFDocument, PDFImage, StandardFonts, rgb } from 'pdf-lib';

export interface SignatureCoordinates {
  page: number; // 1-based page number
  x: number;
  y: number;
  width: number;
  height: number;
}

@Injectable()
export class SignatureEmbeddingService {
  /**
   * Embed a signature image at specified coordinates in the PDF
   * Uses coordinates from DocumentSlot (detected by PdfAnchorLocatorService)
   *
   * NO ANCHOR DETECTION - coordinates must be provided
   *
   * @param pdfBuffer - The original PDF as Uint8Array
   * @param signatureImageBuffer - The signature image as Uint8Array (PNG/JPG)
   * @param coordinates - Exact coordinates where to place signature
   * @returns Updated PDF as Uint8Array
   */
  async embedSignatureAtCoordinates(
    pdfBuffer: Uint8Array,
    signatureImageBuffer: Uint8Array,
    coordinates: SignatureCoordinates,
  ): Promise<Uint8Array> {
    try {
      // Load PDF using pdf-lib
      const pdfDoc = await PDFDocument.load(pdfBuffer);

      // Get the specific page (1-based to 0-based)
      const pages = pdfDoc.getPages();
      const page = pages[coordinates.page - 1];

      if (!page) {
        throw new NotFoundException(
          `Page ${coordinates.page} not found in PDF`,
        );
      }

      // Embed signature image
      await this.embedImageAtPosition(
        pdfDoc,
        page,
        signatureImageBuffer,
        coordinates,
      );

      // Return updated PDF
      return await pdfDoc.save();
    } catch (error) {
      if (
        error instanceof NotFoundException ||
        error instanceof InternalServerErrorException
      ) {
        throw error;
      }

      throw new InternalServerErrorException(
        `Failed to embed signature: ${error instanceof Error ? error.message : 'Unknown error'}`,
      );
    }
  }

  /**
   * Embed multiple signatures at once
   * Useful for batch operations
   *
   * @param pdfBuffer - The original PDF
   * @param signatures - Array of signature data with image and coordinates
   * @returns Updated PDF with all signatures embedded
   */
  async embedMultipleSignatures(
    pdfBuffer: Uint8Array,
    signatures: Array<{
      imageBuffer: Uint8Array;
      coordinates: SignatureCoordinates;
    }>,
  ): Promise<Uint8Array> {
    try {
      // Load PDF once
      const pdfDoc = await PDFDocument.load(pdfBuffer);
      const pages = pdfDoc.getPages();

      // Embed each signature
      for (const signature of signatures) {
        const page = pages[signature.coordinates.page - 1];

        if (!page) {
          throw new NotFoundException(
            `Page ${signature.coordinates.page} not found in PDF`,
          );
        }

        await this.embedImageAtPosition(
          pdfDoc,
          page,
          signature.imageBuffer,
          signature.coordinates,
        );
      }

      // Return updated PDF
      return await pdfDoc.save();
    } catch (error) {
      if (
        error instanceof NotFoundException ||
        error instanceof InternalServerErrorException
      ) {
        throw error;
      }

      throw new InternalServerErrorException(
        `Failed to embed multiple signatures: ${error instanceof Error ? error.message : 'Unknown error'}`,
      );
    }
  }

  async embedTextAtCoordinates(
    pdfBuffer: Uint8Array,
    text: string,
    coordinates: SignatureCoordinates,
  ): Promise<Uint8Array> {
    try {
      const pdfDoc = await PDFDocument.load(pdfBuffer);
      const pages = pdfDoc.getPages();
      const page = pages[coordinates.page - 1];

      if (!page) {
        throw new NotFoundException(
          `Page ${coordinates.page} not found in PDF`,
        );
      }

      const font = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
      const sizeByHeight = Math.max(
        10,
        Math.min(18, coordinates.height * 0.28),
      );
      const widthAtSize = font.widthOfTextAtSize(text, sizeByHeight);
      const fittedSize =
        widthAtSize > coordinates.width - 8
          ? Math.max(8, sizeByHeight * ((coordinates.width - 8) / widthAtSize))
          : sizeByHeight;
      const textWidth = font.widthOfTextAtSize(text, fittedSize);
      const centeredX = coordinates.x + (coordinates.width - textWidth) / 2;
      const centeredY = coordinates.y + (coordinates.height - fittedSize) / 2;

      this.coverAnchorArea(page, coordinates);
      page.drawText(text, {
        x: centeredX,
        y: centeredY,
        size: fittedSize,
        font,
        color: rgb(0.85, 0.1, 0.1),
      });

      return await pdfDoc.save();
    } catch (error) {
      if (
        error instanceof NotFoundException ||
        error instanceof InternalServerErrorException
      ) {
        throw error;
      }

      throw new InternalServerErrorException(
        `Failed to embed text: ${error instanceof Error ? error.message : 'Unknown error'}`,
      );
    }
  }

  /**
   * Embed image at specific position on a PDF page
   */
  private async embedImageAtPosition(
    pdfDoc: PDFDocument,
    page: ReturnType<PDFDocument['getPages']>[0],
    imageBuffer: Uint8Array,
    coordinates: SignatureCoordinates,
  ): Promise<void> {
    try {
      // Detect image type and embed
      const image = await this.embedImage(pdfDoc, imageBuffer);

      // Calculate scaled dimensions maintaining aspect ratio
      const { width: imgWidth, height: imgHeight } = image.scale(1);
      const scaledDimensions = this.calculateScaledDimensions(
        imgWidth,
        imgHeight,
        coordinates.width,
        coordinates.height,
      );

      // Calculate centered position within the coordinate box
      const centeredX =
        coordinates.x + (coordinates.width - scaledDimensions.width) / 2;
      const centeredY =
        coordinates.y + (coordinates.height - scaledDimensions.height) / 2;

      // Cover the anchor marker area with a white rectangle first (optional)
      // This ensures any anchor text is completely hidden
      this.coverAnchorArea(page, coordinates);

      // Draw the signature image
      page.drawImage(image, {
        x: centeredX,
        y: centeredY,
        width: scaledDimensions.width,
        height: scaledDimensions.height,
      });
    } catch (error) {
      throw new InternalServerErrorException(
        `Failed to embed image at position: ${error instanceof Error ? error.message : 'Unknown error'}`,
      );
    }
  }

  /**
   * Embed image into PDF document (supports PNG and JPG)
   */
  private async embedImage(
    pdfDoc: PDFDocument,
    imageBuffer: Uint8Array,
  ): Promise<PDFImage> {
    try {
      // Try PNG first
      return await pdfDoc.embedPng(imageBuffer);
    } catch {
      try {
        // Fallback to JPG
        return await pdfDoc.embedJpg(imageBuffer);
      } catch (error) {
        throw new InternalServerErrorException(
          `Unsupported image format. Only PNG and JPG are supported. Error: ${error instanceof Error ? error.message : 'Unknown'}`,
        );
      }
    }
  }

  /**
   * Calculate scaled dimensions maintaining aspect ratio
   */
  private calculateScaledDimensions(
    originalWidth: number,
    originalHeight: number,
    maxWidth: number,
    maxHeight: number,
  ): { width: number; height: number } {
    const aspectRatio = originalWidth / originalHeight;
    const targetAspectRatio = maxWidth / maxHeight;

    let width: number;
    let height: number;

    if (aspectRatio > targetAspectRatio) {
      // Image is wider than target box
      width = maxWidth;
      height = maxWidth / aspectRatio;
    } else {
      // Image is taller than target box
      height = maxHeight;
      width = maxHeight * aspectRatio;
    }

    return { width, height };
  }

  /**
   * Cover the anchor marker area with a white rectangle
   * This ensures the [[SIGN:...]] text is not visible after signature embedding
   */
  private coverAnchorArea(
    page: ReturnType<PDFDocument['getPages']>[0],
    coordinates: SignatureCoordinates,
  ): void {
    try {
      page.drawRectangle({
        x: coordinates.x,
        y: coordinates.y,
        width: coordinates.width,
        height: coordinates.height,
        color: rgb(1, 1, 1), // White color to match page background
        borderWidth: 0,
      });
    } catch (error) {
      console.error('Failed to cover anchor area:', error);
      // Non-critical error, continue with signature embedding
    }
  }

  /**
   * Draw debug box for visual testing (optional helper)
   * Useful for verifying coordinate accuracy
   */
  async drawDebugBox(
    pdfBuffer: Uint8Array,
    coordinates: SignatureCoordinates,
    color: { r: number; g: number; b: number } = { r: 1, g: 0, b: 0 },
  ): Promise<Uint8Array> {
    try {
      const pdfDoc = await PDFDocument.load(pdfBuffer);
      const pages = pdfDoc.getPages();
      const page = pages[coordinates.page - 1];

      if (!page) {
        throw new NotFoundException(
          `Page ${coordinates.page} not found in PDF`,
        );
      }

      // Draw red rectangle at signature position
      page.drawRectangle({
        x: coordinates.x,
        y: coordinates.y,
        width: coordinates.width,
        height: coordinates.height,
        borderColor: rgb(color.r, color.g, color.b),
        borderWidth: 2,
        opacity: 0.5,
      });

      return await pdfDoc.save();
    } catch (error) {
      throw new InternalServerErrorException(
        `Failed to draw debug box: ${error instanceof Error ? error.message : 'Unknown error'}`,
      );
    }
  }
}
