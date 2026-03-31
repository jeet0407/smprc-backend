import { createElement } from 'react';
import type { ReactElement } from 'react';
import { renderToStream } from '@react-pdf/renderer';
import { EventDocument } from './EventDocument';
import { FinancialApprovalDocument } from './FinancialApprovalDocument';
import type { EventDocumentData, FinancialApprovalDocumentData } from './types';

type DOMMatrixConstructor = typeof DOMMatrix;

const globalWithDomMatrix = globalThis as typeof globalThis & {
  DOMMatrix?: DOMMatrixConstructor;
};

const renderPdfToStream = renderToStream as (
  element: ReactElement,
) => Promise<NodeJS.ReadableStream>;

// Polyfill DOMMatrix for Node.js environment
if (typeof globalWithDomMatrix.DOMMatrix === 'undefined') {
  class DOMMatrixPolyfill {
    m11: number;
    m12: number;
    m13: number;
    m14: number;
    m21: number;
    m22: number;
    m23: number;
    m24: number;
    m31: number;
    m32: number;
    m33: number;
    m34: number;
    m41: number;
    m42: number;
    m43: number;
    m44: number;
    a: number;
    b: number;
    c: number;
    d: number;
    e: number;
    f: number;

    constructor(init?: string | number[]) {
      this.m11 = this.a = 1;
      this.m12 = this.b = 0;
      this.m21 = this.c = 0;
      this.m22 = this.d = 1;
      this.m41 = this.e = 0;
      this.m42 = this.f = 0;
      this.m13 =
        this.m14 =
        this.m23 =
        this.m24 =
        this.m31 =
        this.m32 =
        this.m34 =
          0;
      this.m33 = this.m44 = 1;
      this.m43 = 0;

      if (init && Array.isArray(init)) {
        if (init.length >= 6) {
          this.m11 = this.a = init[0];
          this.m12 = this.b = init[1];
          this.m21 = this.c = init[2];
          this.m22 = this.d = init[3];
          this.m41 = this.e = init[4];
          this.m42 = this.f = init[5];
        }
      }
    }

    static fromFloat32Array(array32: Float32Array): DOMMatrixPolyfill {
      return new DOMMatrixPolyfill(Array.from(array32));
    }

    static fromFloat64Array(array64: Float64Array): DOMMatrixPolyfill {
      return new DOMMatrixPolyfill(Array.from(array64));
    }

    static fromMatrix(other?: DOMMatrixInit): DOMMatrixPolyfill {
      if (!other) {
        return new DOMMatrixPolyfill();
      }

      return new DOMMatrixPolyfill([
        other.a ?? 1,
        other.b ?? 0,
        other.c ?? 0,
        other.d ?? 1,
        other.e ?? 0,
        other.f ?? 0,
      ]);
    }

    translate(x: number, y: number): DOMMatrixPolyfill {
      const result = new DOMMatrixPolyfill();
      result.m11 = this.m11;
      result.m12 = this.m12;
      result.m21 = this.m21;
      result.m22 = this.m22;
      result.m41 = this.m11 * x + this.m21 * y + this.m41;
      result.m42 = this.m12 * x + this.m22 * y + this.m42;
      result.a = result.m11;
      result.b = result.m12;
      result.c = result.m21;
      result.d = result.m22;
      result.e = result.m41;
      result.f = result.m42;
      return result;
    }

    scale(scaleX: number, scaleY?: number): DOMMatrixPolyfill {
      const sy = scaleY ?? scaleX;
      const result = new DOMMatrixPolyfill();
      result.m11 = this.m11 * scaleX;
      result.m12 = this.m12 * scaleX;
      result.m21 = this.m21 * sy;
      result.m22 = this.m22 * sy;
      result.m41 = this.m41;
      result.m42 = this.m42;
      result.a = result.m11;
      result.b = result.m12;
      result.c = result.m21;
      result.d = result.m22;
      result.e = result.m41;
      result.f = result.m42;
      return result;
    }

    multiply(other: DOMMatrixPolyfill): DOMMatrixPolyfill {
      const result = new DOMMatrixPolyfill();
      result.m11 = this.m11 * other.m11 + this.m21 * other.m12;
      result.m12 = this.m12 * other.m11 + this.m22 * other.m12;
      result.m21 = this.m11 * other.m21 + this.m21 * other.m22;
      result.m22 = this.m12 * other.m21 + this.m22 * other.m22;
      result.m41 = this.m11 * other.m41 + this.m21 * other.m42 + this.m41;
      result.m42 = this.m12 * other.m41 + this.m22 * other.m42 + this.m42;
      result.a = result.m11;
      result.b = result.m12;
      result.c = result.m21;
      result.d = result.m22;
      result.e = result.m41;
      result.f = result.m42;
      return result;
    }

    transformPoint(point: { x: number; y: number }): { x: number; y: number } {
      return {
        x: this.m11 * point.x + this.m21 * point.y + this.m41,
        y: this.m12 * point.x + this.m22 * point.y + this.m42,
      };
    }

    inverse(): DOMMatrixPolyfill {
      const det = this.m11 * this.m22 - this.m12 * this.m21;
      if (det === 0) return new DOMMatrixPolyfill();

      const result = new DOMMatrixPolyfill();
      result.m11 = this.m22 / det;
      result.m12 = -this.m12 / det;
      result.m21 = -this.m21 / det;
      result.m22 = this.m11 / det;
      result.m41 = (this.m21 * this.m42 - this.m22 * this.m41) / det;
      result.m42 = (this.m12 * this.m41 - this.m11 * this.m42) / det;
      result.a = result.m11;
      result.b = result.m12;
      result.c = result.m21;
      result.d = result.m22;
      result.e = result.m41;
      result.f = result.m42;
      return result;
    }
  }

  globalWithDomMatrix.DOMMatrix =
    DOMMatrixPolyfill as unknown as DOMMatrixConstructor;
}

export * from './types';

// Server-side PDF generation function
export async function generateEventPDF(
  data: EventDocumentData,
): Promise<Buffer> {
  // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-assignment
  const pdfElement = createElement(EventDocument, { data });
  const stream = await renderPdfToStream(pdfElement);

  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    stream.on('data', (chunk: Buffer) => chunks.push(chunk));
    stream.on('end', () => resolve(Buffer.concat(chunks)));
    stream.on('error', reject);
  });
}

export async function generateFinancialApprovalPDF(
  data: FinancialApprovalDocumentData,
): Promise<Buffer> {
  // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-assignment
  const pdfElement = createElement(FinancialApprovalDocument, { data });
  const stream = await renderPdfToStream(pdfElement);

  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    stream.on('data', (chunk: Buffer) => chunks.push(chunk));
    stream.on('end', () => resolve(Buffer.concat(chunks)));
    stream.on('error', reject);
  });
}
