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
    marginBottom: 15,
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

  // Two column table
  labelCell: {
    width: '35%',
    borderRight: '1 solid #000',
    padding: 6,
    fontSize: 9,
    fontWeight: 'bold',
  },

  valueCell: {
    width: '65%',
    padding: 6,
    fontSize: 9,
  },

  valueCellMultiline: {
    width: '65%',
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

  // Signature styles
  signatureContainer: {
    marginBottom: 15,
    border: '1 solid #000',
    padding: 10,
  },

  signatureSpace: {
    height: 50,
    borderBottom: '1 solid #000',
    marginBottom: 5,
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
    marginBottom: 15,
  },

  approvalBlock: {
    width: '32%',
    border: '1 solid #000',
    padding: 8,
    textAlign: 'center',
  },

  approvalText: {
    fontSize: 9,
    marginBottom: 30,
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
