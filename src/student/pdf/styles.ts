import { StyleSheet } from '@react-pdf/renderer';

export const styles = StyleSheet.create({
  // Page styles
  page: {
    padding: 40,
    fontSize: 10,
    fontFamily: 'Helvetica',
  },

  // Header styles
  headerImage: {
    width: '100%',
    marginBottom: 10,
  },

  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 15,
  },

  headerText: {
    fontSize: 10,
  },

  // Section heading
  sectionHeading: {
    fontSize: 11,
    fontWeight: 'bold',
    textAlign: 'center',
    padding: 6,
    backgroundColor: '#f0f0f0',
    borderBottom: '1 solid #000',
  },

  // Table styles
  tableContainer: {
    marginBottom: 8,
    border: '1 solid #000',
  },

  tableRow: {
    flexDirection: 'row',
    borderBottom: '1 solid #000',
    minHeight: 24,
  },

  tableRowLast: {
    flexDirection: 'row',
    minHeight: 24,
  },

  // Three column table (label : value)
  labelCell: {
    width: '40%',
    borderRight: '1 solid #000',
    padding: 6,
    fontSize: 9,
    fontWeight: 'bold',
  },

  colonCell: {
    width: '5%',
    borderRight: '1 solid #000',
    padding: 6,
    fontSize: 9,
    textAlign: 'center',
    justifyContent: 'center',
    alignItems: 'center',
  },

  valueCell: {
    width: '55%',
    padding: 6,
    fontSize: 9,
  },

  valueCellMultiline: {
    width: '55%',
    padding: 6,
    fontSize: 9,
    minHeight: 50,
  },

  // Financial table
  financialDescCell: {
    width: '70%',
    borderRight: '1 solid #000',
    padding: 6,
    fontSize: 9,
  },

  financialAmountCell: {
    width: '30%',
    padding: 6,
    fontSize: 9,
    textAlign: 'right',
  },

  financialTotalRow: {
    flexDirection: 'row',
    backgroundColor: '#f0f0f0',
    fontWeight: 'bold',
  },

  financialApprovalTitleBlock: {
    alignItems: 'center',
    marginBottom: 12,
  },

  financialApprovalDepartment: {
    fontSize: 11,
    marginBottom: 4,
  },

  financialApprovalTitle: {
    fontSize: 14,
    fontWeight: 'bold',
    textDecoration: 'underline',
  },

  financialApprovalHeaderRow: {
    flexDirection: 'row',
    borderBottom: '1 solid #000',
    backgroundColor: '#f0f0f0',
  },

  financialApprovalHeaderCellSerial: {
    width: '10%',
    borderRight: '1 solid #000',
    padding: 5,
    fontSize: 8,
    fontWeight: 'bold',
    textAlign: 'center',
  },

  financialApprovalHeaderCellSupplier: {
    width: '26%',
    borderRight: '1 solid #000',
    padding: 5,
    fontSize: 8,
    fontWeight: 'bold',
  },

  financialApprovalHeaderCellQty: {
    width: '10%',
    borderRight: '1 solid #000',
    padding: 5,
    fontSize: 8,
    fontWeight: 'bold',
    textAlign: 'center',
  },

  financialApprovalHeaderCellRate: {
    width: '16%',
    borderRight: '1 solid #000',
    padding: 5,
    fontSize: 8,
    fontWeight: 'bold',
    textAlign: 'right',
  },

  financialApprovalHeaderCellTotal: {
    width: '16%',
    borderRight: '1 solid #000',
    padding: 5,
    fontSize: 8,
    fontWeight: 'bold',
    textAlign: 'right',
  },

  financialApprovalHeaderCellRemarks: {
    width: '22%',
    padding: 5,
    fontSize: 8,
    fontWeight: 'bold',
  },

  financialApprovalBodyRow: {
    flexDirection: 'row',
    borderBottom: '1 solid #000',
    minHeight: 30,
  },

  financialApprovalBodyCellSerial: {
    width: '10%',
    borderRight: '1 solid #000',
    padding: 5,
    fontSize: 8,
    textAlign: 'center',
  },

  financialApprovalBodyCellSupplier: {
    width: '26%',
    borderRight: '1 solid #000',
    padding: 5,
    fontSize: 8,
  },

  financialApprovalBodyCellQty: {
    width: '10%',
    borderRight: '1 solid #000',
    padding: 5,
    fontSize: 8,
    textAlign: 'center',
  },

  financialApprovalBodyCellRate: {
    width: '16%',
    borderRight: '1 solid #000',
    padding: 5,
    fontSize: 8,
    textAlign: 'right',
  },

  financialApprovalBodyCellTotal: {
    width: '16%',
    borderRight: '1 solid #000',
    padding: 5,
    fontSize: 8,
    textAlign: 'right',
  },

  financialApprovalBodyCellRemarks: {
    width: '22%',
    padding: 5,
    fontSize: 8,
  },

  financialApprovalTotalRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    padding: 6,
    backgroundColor: '#f0f0f0',
  },

  financialApprovalTotalLabel: {
    fontSize: 9,
    fontWeight: 'bold',
  },

  financialApprovalTotalValue: {
    fontSize: 9,
    fontWeight: 'bold',
  },

  // Signature styles
  signatureContainer: {
    marginBottom: 15,
    border: '1 solid #000',
    padding: 10,
  },

  signatureSpace: {
    height: 90,
    borderBottom: '1 solid #000',
    marginBottom: 5,
    position: 'relative',
    display: 'flex',
    justifyContent: 'center',
    alignItems: 'center',
  },

  signatureLabel: {
    fontSize: 9,
    fontWeight: 'bold',
    marginTop: 3,
  },

  signatureValue: {
    fontSize: 9,
    marginTop: 2,
  },

  // Faculty signature grid
  facultyGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    marginBottom: 15,
  },

  facultyBlock: {
    width: '48%',
    border: '1 solid #000',
    padding: 8,
    marginBottom: 10,
  },

  facultyBlockThree: {
    width: '32%',
    border: '1 solid #000',
    padding: 8,
    marginBottom: 10,
  },

  // Approval signatures
  approvalRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 8,
  },

  approvalBlock: {
    width: '32%',
    border: '1 solid #000',
    padding: 6,
    textAlign: 'center',
  },

  approvalText: {
    fontSize: 9,
    marginBottom: 8,
  },

  approvalName: {
    fontSize: 9,
    fontWeight: 'bold',
    marginTop: 5,
  },

  approvalDesignation: {
    fontSize: 8,
    marginTop: 2,
  },

  // Notice text
  noticeText: {
    fontSize: 8,
    fontStyle: 'italic',
    marginBottom: 15,
    padding: 8,
    backgroundColor: '#fffacd',
    border: '1 solid #000',
  },

  // Atomic block wrapper
  atomicBlock: {
    // This ensures the block doesn't break across pages
  },
});
