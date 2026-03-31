/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
import React from 'react';
import { Document, Page, View, Text, Image } from '@react-pdf/renderer';
import { styles } from './styles';
import { TwoColumnTable } from './components/TwoColumnTable';
import { FinancialTable } from './components/FinancialTable';
import { SignatureBlock } from './components/SignatureBlock';
import { FacultySignatureGrid } from './components/FacultySignatureGrid';
import { OfficeUseTable } from './components/OfficeUseTable';
import { ApprovalSignatures } from './components/ApprovalSignatures';
import type { EventDocumentData } from './types';
import * as path from 'path';
import * as fs from 'fs';

interface EventDocumentProps {
  data: EventDocumentData;
}

// Read and convert header image to base64 once at module load
// Path resolution: works from both src and dist directories
const getHeaderImagePath = () => {
  // Try current directory first (dist)
  const distPath = path.join(__dirname, 'header.png');
  if (fs.existsSync(distPath)) {
    return distPath;
  }

  // Fallback to src directory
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

  // Last resort: relative to project root
  return path.join(process.cwd(), 'src', 'student', 'pdf', 'header.png');
};

let headerImageBase64 = '';
try {
  const headerImagePath = getHeaderImagePath();
  const imageBuffer = fs.readFileSync(headerImagePath);
  headerImageBase64 = `data:image/png;base64,${imageBuffer.toString('base64')}`;
} catch (error) {
  console.error('Error loading header image:', error);
}

export const EventDocument: React.FC<EventDocumentProps> = ({ data }) => {
  return (
    <Document>
      <Page size="A4" style={styles.page}>
        {/* HEADER - Only on first page */}
        <View>
          {headerImageBase64 && (
            <Image src={headerImageBase64} style={styles.headerImage} />
          )}
          <View style={styles.headerRow}>
            <Text style={styles.headerText}>No. : {data.documentNumber}</Text>
            <Text style={styles.headerText}>Date : {data.date}</Text>
          </View>
        </View>

        {/* SECTION 1 - Basic Event Details */}
        <TwoColumnTable
          rows={[
            { label: 'Subject', value: data.subject },
            {
              label: 'Chapter/Club/Society/Section Name',
              value: data.chapterName,
            },
            {
              label: 'Chapter/Club/Society/Section Code No',
              value: data.chapterCode,
            },
            {
              label: 'Schedule of Event (Date, Day)',
              value: data.scheduleDate,
            },
            { label: 'Event Venue', value: data.eventVenue },
          ]}
        />

        {/* SECTION 2 - About the Event */}
        <TwoColumnTable
          heading="About the Event"
          rows={[
            { label: 'Title of the event', value: data.eventTitle },
            { label: 'Category of the Event', value: data.eventCategory },
            {
              label: 'Brief Description (Maximum 100 Words)',
              value: data.briefDescription,
              multiline: true,
            },
            {
              label: 'Objectives (Maximum 100 Words)',
              value: data.objectives,
              multiline: true,
            },
            { label: 'Target Audience', value: data.targetAudience },
            {
              label: 'Expected Number of Participants',
              value: data.expectedParticipants,
            },
            {
              label:
                'Name of Judges / Expert (Minimum 2) with designation / institute / company',
              value: data.judges,
              multiline: true,
            },
          ]}
        />

        {/* SECTION 3 - Financial Proposal */}
        <FinancialTable items={data.financialItems} />

        {/* SECTION 4 - Student Signature */}
        <SignatureBlock
          title="Student Head"
          slotKey="student_signature"
          fields={[
            { label: 'Name', value: data.studentSignature.name },
            { label: 'Admission No', value: data.studentSignature.rollNo },
            { label: 'Branch', value: data.studentSignature.branch },
            { label: 'Mobile No', value: data.studentSignature.mobileNo },
          ]}
        />

        {/* SECTION 4 - Faculty Signatures */}
        <FacultySignatureGrid faculties={data.facultySignatures} />
      </Page>

      {/* Page 2 - Office Use */}
      <Page size="A4" style={styles.page}>
        {/* HEADER - Image only, no No./Date */}
        <View>
          {headerImageBase64 && (
            <Image src={headerImageBase64} style={styles.headerImage} />
          )}
        </View>

        {/* SECTION 5 - Office Use */}
        <OfficeUseTable data={data.officeUse} />

        {/* SECTION 7 - Approval Signatures */}
        <ApprovalSignatures
          needsDirectorSignature={data.needsDirectorSignature}
        />
      </Page>
    </Document>
  );
};
