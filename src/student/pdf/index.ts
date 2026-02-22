/* eslint-disable @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access */
import React from 'react';
import ReactPDF from '@react-pdf/renderer';
import { EventDocument } from './EventDocument';
import type { EventDocumentData } from './types';

export * from './types';

// Server-side PDF generation function
export async function generateEventPDF(
  data: EventDocumentData,
): Promise<Buffer> {
  const stream = await ReactPDF.renderToStream(
    React.createElement(EventDocument, { data }),
  );

  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    stream.on('data', (chunk: Buffer) => chunks.push(chunk));
    stream.on('end', () => resolve(Buffer.concat(chunks)));
    stream.on('error', reject);
  });
}
