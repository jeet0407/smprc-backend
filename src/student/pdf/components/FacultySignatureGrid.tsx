import React from 'react';
import { View, Text } from '@react-pdf/renderer';
import { styles } from '../styles';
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
          return (
            <View key={index} style={blockStyle}>
              <View style={styles.signatureSpace} />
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
