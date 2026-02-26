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
} from './services';

@Module({
  imports: [AuditModule, S3Module],
  controllers: [StudentController],
  providers: [
    StudentService,
    PdfAnchorLocatorService,
    SignatureEmbeddingService,
    SlotGeneratorService,
    DocumentSubmissionService,
    ApprovalService,
    RejectionService,
  ],
  exports: [StudentService, ApprovalService, RejectionService],
})
export class StudentModule {}
