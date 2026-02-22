import React from 'react';
import { View, Text } from '@react-pdf/renderer';
import { styles } from '../styles';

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
          <Text style={styles.approvalText}>Recommended / Not Recommended</Text>
          <Text style={styles.approvalName}>Dr. Rakesh Maurya</Text>
          <Text style={styles.approvalDesignation}>Chairman, F & SW</Text>
        </View>
        <View style={styles.approvalBlock}>
          <Text style={styles.approvalText}>Recommended / Not Recommended</Text>
          <Text style={styles.approvalName}>Dr. Shweta N. Shah</Text>
          <Text style={styles.approvalDesignation}>Associate Dean (SW)</Text>
        </View>
        <View style={styles.approvalBlock}>
          <Text style={styles.approvalText}>Approved / Not Approved</Text>
          <Text style={styles.approvalName}>Dr. Sanjay R. Patel</Text>
          <Text style={styles.approvalDesignation}>
            Dean (Students Welfare)
          </Text>
        </View>
      </View>

      {/* Optional Director Signature */}
      {needsDirectorSignature && (
        <View style={[styles.approvalBlock, { width: '100%' }]}>
          <Text style={styles.approvalText}>Approved / Not Approved</Text>
          <Text style={styles.approvalName}>Director</Text>
        </View>
      )}
    </View>
  );
};
