import React from 'react';
import { View, Text } from '@react-pdf/renderer';
import { styles } from '../styles';
import { PdfSignatureAnchor } from './PdfSignatureAnchor';

interface ApprovalSignaturesProps {
  needsDirectorSignature: boolean;
}

export const ApprovalSignatures = ({
  needsDirectorSignature,
}: ApprovalSignaturesProps): React.ReactElement => {
  return (
    <View wrap={false}>
      {/* Three approval signatures */}
      <View style={styles.approvalRow}>
        <View style={styles.approvalBlock}>
          <View
            style={[styles.signatureSpace, { height: 100, marginBottom: 3 }]}
            wrap={false}
          >
            <PdfSignatureAnchor slotKey="chairman_signature" />
          </View>
          <Text style={styles.approvalText}>Recommended / Not Recommended</Text>
          <Text style={styles.approvalName}>Dr. Rakesh Maurya</Text>
          <Text style={styles.approvalDesignation}>Chairman, F & SW</Text>
        </View>
        <View style={styles.approvalBlock}>
          <View
            style={[styles.signatureSpace, { height: 100, marginBottom: 3 }]}
            wrap={false}
          >
            <PdfSignatureAnchor slotKey="associate_dean_signature" />
          </View>
          <Text style={styles.approvalText}>Recommended / Not Recommended</Text>
          <Text style={styles.approvalName}>Dr. Shweta N. Shah</Text>
          <Text style={styles.approvalDesignation}>Associate Dean (SW)</Text>
        </View>
        <View style={styles.approvalBlock}>
          <View
            style={[styles.signatureSpace, { height: 100, marginBottom: 3 }]}
            wrap={false}
          >
            <PdfSignatureAnchor slotKey="dean_signature" />
          </View>
          <Text style={styles.approvalText}>Approved / Not Approved</Text>
          <Text style={styles.approvalName}>Dr. Sanjay R. Patel</Text>
          <Text style={styles.approvalDesignation}>
            Dean (Students Welfare)
          </Text>
        </View>
      </View>

      {/* Optional Director Signature - Physical only, no digital anchor */}
      {needsDirectorSignature && (
        <View style={[styles.approvalBlock, { width: '100%' }]}>
          <View
            style={[styles.signatureSpace, { height: 80, marginBottom: 3 }]}
          />
          <Text style={styles.approvalText}>Approved / Not Approved</Text>
          <Text style={styles.approvalName}>Director</Text>
          <Text style={styles.approvalDesignation}>
            (Physical Signature Required)
          </Text>
        </View>
      )}
    </View>
  );
};
