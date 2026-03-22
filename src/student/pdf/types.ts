// Types for PDF Document Generation

export interface FacultySignatureData {
  facultyId: string;
  facultyName: string;
  department: string;
  designation: string;
  mobileNumber: string;
}

export interface FinancialItem {
  description: string;
  amount: number;
}

export interface StudentSignatureData {
  name: string;
  rollNo: string;
  branch: string;
  mobileNo: string;
}

export interface OfficeUseData {
  totalAllocatedBudget: number;
  allocatedSpent: number;
  sponsorBudget: number;
  proposedFromSponsor: number;
  proposedFromAllocated: number;
}

export interface FinancialSupplierItem {
  supplierName: string;
  quantity: number;
  rateWithGst: number;
  totalAmount: number;
  remarks?: string;
}

export interface EventDocumentData {
  // Document metadata
  documentNumber: string;
  date: string;

  // Section 1: Basic Event Details
  subject: string;
  chapterName: string;
  chapterCode: string;
  scheduleDate: string;
  eventVenue: string;

  // Section 2: About the Event
  eventTitle: string;
  eventCategory: string;
  briefDescription: string;
  objectives: string;
  targetAudience: string;
  expectedParticipants: number;
  judges: string; // Comma-separated list

  // Section 3: Financial Proposal
  financialItems: FinancialItem[];

  // Section 4: Signatures
  studentSignature: StudentSignatureData;
  facultySignatures: FacultySignatureData[];

  // Section 5: Office Use
  officeUse: OfficeUseData;

  // Section 7: Optional Director Signature
  needsDirectorSignature: boolean;
}

export interface FinancialApprovalDocumentData {
  documentNumber: string;
  submissionDate: string;
  departmentName: string;
  itemName: string;
  approvalNoteNumber: string;
  approvalNoteDate: string;
  estimatedCost: number;
  budgetHead: string;
  tenderId: string;
  tenderRefNo: string;
  modeOfProcurement: string;
  supplierItems: FinancialSupplierItem[];
  studentSignature: StudentSignatureData;
  facultySignatures: FacultySignatureData[];
  needsDirectorSignature: boolean;
}
