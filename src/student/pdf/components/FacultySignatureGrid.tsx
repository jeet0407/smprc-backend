import React from 'react';
import { View, Text } from '@react-pdf/renderer';
import { styles } from '../styles';
import { PdfSignatureAnchor } from './PdfSignatureAnchor';
import type { FacultySignatureData } from '../types';

interface FacultySignatureGridProps {
  faculties: FacultySignatureData[];
}

export const FacultySignatureGrid = ({
  faculties,
}: FacultySignatureGridProps): React.ReactElement => {
  const blockStyle =
    faculties.length <= 2 ? styles.facultyBlock : styles.facultyBlockThree;

  return (
    <View style={styles.facultyGrid} wrap={false}>
      {faculties.map(
        (faculty: FacultySignatureData, index: number): React.ReactElement => {
          // Generate anchor key for each faculty: faculty_1_signature, faculty_2_signature, etc.
          const slotKey = `faculty_${index + 1}_signature`;

          return (
            <View key={index} style={blockStyle}>
              <View style={styles.signatureSpace} wrap={false}>
                {/* Invisible anchor marker for signature placement */}
                <PdfSignatureAnchor slotKey={slotKey} />
              </View>
              <Text style={styles.signatureLabel}>{faculty.facultyName}</Text>
              <Text style={styles.signatureValue}>
                Department: {faculty.department}
              </Text>
              <Text style={styles.signatureValue}>
                Designation: {faculty.designation}
              </Text>
              <Text style={styles.signatureValue}>
                Mobile: {faculty.mobileNumber}
              </Text>
            </View>
          );
        },
      )}
    </View>
  );
};
