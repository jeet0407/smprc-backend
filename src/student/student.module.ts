import { Module } from '@nestjs/common';
import { StudentController } from './student.controller';
import { StudentService } from './student.service';
import { AuditModule } from '../audit/audit.module';
import { S3Module } from '../s3/s3.module';
import {
  PdfAnchorLocatorService,
  SignatureEmbeddingService,
  SlotGeneratorService,
  DocumentSubmissionService,
  ApprovalService,
  RejectionService,
  FinancialDeadlineService,
  FacultyLeaveWorkflowService,
} from './services';
import { EmailModule } from '../email/email.module';

@Module({
  imports: [AuditModule, S3Module, EmailModule],
  controllers: [StudentController],
  providers: [
    StudentService,
    PdfAnchorLocatorService,
    SignatureEmbeddingService,
    SlotGeneratorService,
    DocumentSubmissionService,
    ApprovalService,
    RejectionService,
    FinancialDeadlineService,
    FacultyLeaveWorkflowService,
  ],
  exports: [
    StudentService,
    ApprovalService,
    RejectionService,
    FacultyLeaveWorkflowService,
  ],
})
export class StudentModule {}
