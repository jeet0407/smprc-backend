import React from 'react';
import { Text } from '@react-pdf/renderer';

interface PdfSignatureAnchorProps {
  slotKey: string;
}

/**
 * TRUE CENTERED ANCHOR
 *
 * Places anchor at the geometric center of signature box.
 * This ensures signature embedding is perfectly centered.
 */
export const PdfSignatureAnchor = ({
  slotKey,
}: PdfSignatureAnchorProps): React.ReactElement => {
  const anchorText = `[[SIGN:${slotKey}]]`;

  return (
    <Text
      style={{
        position: 'absolute',

        // ⭐ CENTER INSIDE BOX
        left: '50%',
        top: '50%',

        // ⭐ SHIFT BACK HALF SIZE
        transform: 'translate(-50%, -50%)',

        // invisible but detectable
        fontSize: 0.1,
        color: 'white',
        opacity: 0.01,
        userSelect: 'none',
      }}
    >
      {anchorText}
    </Text>
  );
};
