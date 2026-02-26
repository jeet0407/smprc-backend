import React from 'react';
import { Text } from '@react-pdf/renderer';

interface PdfSignatureAnchorProps {
  slotKey: string;
}

/**
 * TRUE CENTERED ANCHOR (REACT-PDF SAFE)
 *
 * Renders as a direct flow child — NO absolute positioning.
 * The parent signatureSpace container uses flex centering
 * (justifyContent: 'center', alignItems: 'center') to place
 * this anchor at the geometric center of the signature box.
 *
 * This approach works reliably in ALL layout contexts:
 * full-width blocks, flex-row items (faculty grid, approval row), etc.
 */
export const PdfSignatureAnchor = ({
  slotKey,
}: PdfSignatureAnchorProps): React.ReactElement => {
  const anchorText = `[[SIGN:${slotKey}]]`;

  return (
    <Text
      style={{
        fontSize: 0.1,
        color: 'white',
        opacity: 0.01,
      }}
    >
      {anchorText}
    </Text>
  );
};
