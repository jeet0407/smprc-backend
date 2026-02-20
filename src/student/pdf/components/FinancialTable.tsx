import React from 'react';
import { View, Text } from '@react-pdf/renderer';
import { styles } from '../styles';
import type { FinancialItem } from '../types';

interface FinancialTableProps {
  items: FinancialItem[];
}

export const FinancialTable: React.FC<FinancialTableProps> = ({ items }) => {
  const total = items.reduce((sum, item) => sum + item.amount, 0);

  return (
    <View style={styles.tableContainer} wrap={false}>
      <View>
        <Text style={styles.sectionHeading}>Financial Proposal</Text>
      </View>
      {items.map((item, index) => (
        <View key={index} style={styles.tableRow}>
          <View style={styles.financialDescCell}>
            <Text>{item.description}</Text>
          </View>
          <View style={styles.financialAmountCell}>
            <Text>₹ {item.amount.toLocaleString('en-IN')}</Text>
          </View>
        </View>
      ))}
      <View style={styles.financialTotalRow}>
        <View style={styles.financialDescCell}>
          <Text>TOTAL</Text>
        </View>
        <View style={styles.financialAmountCell}>
          <Text>₹ {total.toLocaleString('en-IN')}</Text>
        </View>
      </View>
    </View>
  );
};
