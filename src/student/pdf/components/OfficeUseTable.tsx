import React from 'react';
import { View, Text } from '@react-pdf/renderer';
import { styles } from '../styles';
import type { OfficeUseData } from '../types';

interface OfficeUseTableProps {
  data: OfficeUseData;
}

/* eslint-disable @typescript-eslint/no-unsafe-return */
export const OfficeUseTable: React.FC<OfficeUseTableProps> = ({ data }) => {
  // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
  const {
    totalAllocatedBudget,
    allocatedSpent,
    proposedFromSponsor,
    proposedFromAllocated,
  } = data;
  const balance =
    totalAllocatedBudget -
    allocatedSpent -
    proposedFromAllocated +
    (totalAllocatedBudget - allocatedSpent - proposedFromSponsor);

  const rows = [
    {
      label: 'Total amount Sanctioned in Current Academic Year',
      value: `Rs ${(totalAllocatedBudget as number).toLocaleString('en-IN')}`,
    },
    {
      label: 'Amount Utilized from allocated budget',
      value: `Rs ${(allocatedSpent as number).toLocaleString('en-IN')}`,
    },
    {
      label: 'Proposed amount from sponsorship budget',
      value: `Rs ${(proposedFromSponsor as number).toLocaleString('en-IN')}`,
    },
    {
      label: 'Proposed amount from remaining allocated budget',
      value: `Rs ${(proposedFromAllocated as number).toLocaleString('en-IN')}`,
    },
    {
      label: 'Balance Amount',
      value: `Rs ${balance.toLocaleString('en-IN')}`,
    },
  ];

  return (
    <View style={[styles.tableContainer]} wrap={false}>
      <View>
        <Text style={styles.sectionHeading}>Office Use</Text>
      </View>
      {rows.map((row, index) => {
        const isLast = index === rows.length - 1;
        return (
          <View
            key={index}
            style={isLast ? styles.tableRowLast : styles.tableRow}
          >
            <View style={styles.labelCell}>
              <Text>{row.label}</Text>
            </View>
            <View style={styles.valueCell}>
              <Text>{row.value}</Text>
            </View>
          </View>
        );
      })}
      {/* Signature area */}
      <View style={{ borderTop: '1 solid #000', padding: 10 }}>
        <View style={styles.signatureSpace} />
        <Text style={styles.signatureLabel}>Signature (Office Clerk)</Text>
      </View>
    </View>
  );
};
