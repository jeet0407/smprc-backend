/* eslint-disable @typescript-eslint/no-unsafe-return */
import * as React from 'react';
import { Text, View } from '@react-pdf/renderer';
import { styles } from '../styles';
import type { FinancialSupplierItem } from '../types';

interface FinancialApprovalSupplierTableProps {
  items: FinancialSupplierItem[];
}

const formatAmount = (amount: number | '-'): string =>
  amount === '-' ? '-' : `Rs ${amount.toLocaleString('en-IN')}`;

export const FinancialApprovalSupplierTable = ({
  items,
}: FinancialApprovalSupplierTableProps): React.JSX.Element => {
  const total = items.reduce((sum, item) => sum + item.totalAmount, 0);

  return (
    <View style={styles.tableContainer}>
      <View style={styles.financialApprovalHeaderRow}>
        <Text style={styles.financialApprovalHeaderCellSerial}>Sr. No</Text>
        <Text style={styles.financialApprovalHeaderCellSupplier}>
          Name of Supplier
        </Text>
        <Text style={styles.financialApprovalHeaderCellQty}>Quantity</Text>
        <Text style={styles.financialApprovalHeaderCellRate}>
          Rate (with GST)
        </Text>
        <Text style={styles.financialApprovalHeaderCellTotal}>
          Total Amount (with GST)
        </Text>
        <Text style={styles.financialApprovalHeaderCellRemarks}>Remarks</Text>
      </View>

      {items.map((item, index) => (
        <View key={index} style={styles.financialApprovalBodyRow}>
          <Text style={styles.financialApprovalBodyCellSerial}>
            {index + 1}
          </Text>
          <Text style={styles.financialApprovalBodyCellSupplier}>
            {item.supplierName}
          </Text>
          <Text style={styles.financialApprovalBodyCellQty}>
            {item.quantity}
          </Text>
          <Text style={styles.financialApprovalBodyCellRate}>
            {formatAmount(item.rateWithGst)}
          </Text>
          <Text style={styles.financialApprovalBodyCellTotal}>
            {formatAmount(item.totalAmount)}/-
          </Text>
          <Text style={styles.financialApprovalBodyCellRemarks}>
            {item.remarks || '-'}
          </Text>
        </View>
      ))}

      <View style={styles.financialApprovalTotalRow}>
        <Text style={styles.financialApprovalTotalLabel}>Grand Total</Text>
        <Text style={styles.financialApprovalTotalValue}>
          {formatAmount(total)}/-
        </Text>
      </View>
    </View>
  );
};
