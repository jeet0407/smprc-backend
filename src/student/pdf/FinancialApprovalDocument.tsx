/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
import React from 'react';
import { Document, Image, Page, Text, View } from '@react-pdf/renderer';
import { styles } from './styles';
import { TwoColumnTable } from './components/TwoColumnTable';
import { SignatureBlock } from './components/SignatureBlock';
import { FacultySignatureGrid } from './components/FacultySignatureGrid';
import { FinancialApprovalSupplierTable } from './components/FinancialApprovalSupplierTable';
import { FinancialApprovalSignatures } from './components/FinancialApprovalSignatures';
import type { FinancialApprovalDocumentData } from './types';
import * as path from 'path';
import * as fs from 'fs';

interface FinancialApprovalDocumentProps {
  data: FinancialApprovalDocumentData;
}

const getHeaderImagePath = () => {
  const distPath = path.join(__dirname, 'header.png');
  if (fs.existsSync(distPath)) {
    return distPath;
  }

  const srcPath = path.join(
    __dirname,
    '..',
    '..',
    '..',
    'src',
    'student',
    'pdf',
    'header.png',
  );
  if (fs.existsSync(srcPath)) {
    return srcPath;
  }

  return path.join(process.cwd(), 'src', 'student', 'pdf', 'header.png');
};

let headerImageBase64 = '';
try {
  const imageBuffer = fs.readFileSync(getHeaderImagePath());
  headerImageBase64 = `data:image/png;base64,${imageBuffer.toString('base64')}`;
} catch (error) {
  console.error('Error loading header image:', error);
}

export const FinancialApprovalDocument: React.FC<
  FinancialApprovalDocumentProps
> = ({ data }) => {
  return (
    <Document>
      <Page size="A4" style={styles.page}>
        <View>
          {headerImageBase64 && (
            <Image src={headerImageBase64} style={styles.headerImage} />
          )}
          <View style={styles.headerRow}>
            <Text style={styles.headerText}>
              File No : {data.documentNumber}
            </Text>
            <Text style={styles.headerText}>Date : {data.submissionDate}</Text>
          </View>
        </View>

        <View style={styles.financialApprovalTitleBlock}>
          <Text style={styles.financialApprovalDepartment}>
            Department/Section Name: {data.departmentName}
          </Text>
          <Text style={styles.financialApprovalTitle}>FINANCIAL APPROVAL</Text>
        </View>

        <TwoColumnTable
          rows={[
            { label: 'Name of Item/Work', value: data.itemName },
            {
              label: 'Approval Note No & Date',
              value: `${data.approvalNoteNumber} / ${data.approvalNoteDate}`,
            },
            {
              label: 'Estimated Cost',
              value: `Rs ${data.estimatedCost.toLocaleString('en-IN')}`,
            },
            { label: 'Budget Head', value: data.budgetHead },
            { label: 'Tender ID', value: data.tenderId },
            { label: 'Tender Ref No', value: data.tenderRefNo },
            {
              label: 'Mode of Procurement',
              value: data.modeOfProcurement,
            },
          ]}
        />

        <FinancialApprovalSupplierTable items={data.supplierItems} />

        <SignatureBlock
          title="Student Head"
          slotKey="student_signature"
          fields={[
            { label: 'Name', value: data.studentSignature.name },
            { label: 'Roll No', value: data.studentSignature.rollNo },
            { label: 'Branch', value: data.studentSignature.branch },
            { label: 'Mobile No', value: data.studentSignature.mobileNo },
          ]}
        />

        <FacultySignatureGrid faculties={data.facultySignatures} />

        <FinancialApprovalSignatures
          needsDirectorSignature={data.needsDirectorSignature}
        />
      </Page>
    </Document>
  );
};
