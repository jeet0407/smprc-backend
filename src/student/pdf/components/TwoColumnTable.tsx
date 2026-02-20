import React from 'react';
import { View, Text } from '@react-pdf/renderer';
import { styles } from '../styles';

interface TwoColumnRow {
  label: string;
  value: string | number;
  multiline?: boolean;
}

interface TwoColumnTableProps {
  heading?: string;
  rows: TwoColumnRow[];
}

export const TwoColumnTable: React.FC<TwoColumnTableProps> = ({ heading, rows }) => {
  return (
    <View style={styles.tableContainer} wrap={false}>
      {heading && (
        <View>
          <Text style={styles.sectionHeading}>{heading}</Text>
        </View>
      )}
      {rows.map((row, index) => {
        const isLast = index === rows.length - 1;
        return (
          <View key={index} style={isLast ? styles.tableRowLast : styles.tableRow}>
            <View style={styles.labelCell}>
              <Text>{row.label}</Text>
            </View>
            <View style={row.multiline ? styles.valueCellMultiline : styles.valueCell}>
              <Text>{row.value}</Text>
            </View>
          </View>
        );
      })}
    </View>
  );
};
