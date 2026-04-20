import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { S3Service } from '../../s3/s3.service';
import { AuditService } from '../../audit/audit.service';
import { EmailService } from '../../email/email.service';
import { SignatureEmbeddingService } from './signature-embedding.service';
import { SlotGeneratorService } from './slot-generator.service';
import { PdfAnchorLocatorService } from './pdf-anchor-locator.service';
import { FinancialDeadlineService } from './financial-deadline.service';
import { FacultyLeaveWorkflowService } from './faculty-leave-workflow.service';
import {
  DocumentStatus,
  UserRole,
  AuditAction,
  DocumentType,
} from '@prisma/client';

export interface DocumentSubmissionData {
  documentId: string;
  selectedFacultyIds: string[];
  needsDirectorSignature: boolean;
}

@Injectable()
export class DocumentSubmissionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly s3: S3Service,
    private readonly audit: AuditService,
    private readonly email: EmailService,
    private readonly signatureEmbedding: SignatureEmbeddingService,
    private readonly slotGenerator: SlotGeneratorService,
    private readonly anchorLocator: PdfAnchorLocatorService,
    private readonly financialDeadline: FinancialDeadlineService,
    private readonly facultyLeaveWorkflow: FacultyLeaveWorkflowService,
  ) {}

  /**
   * Submit a draft document for approval workflow
   * Auto-signs with student signature and starts workflow
   *
   * @param userId - Student head user ID
   * @param data - Submission data with faculty selection
   */
  async submitDocument(
    userId: string,
    data: DocumentSubmissionData,
  ): Promise<{
    message: string;
    document: {
      id: string;
      status: DocumentStatus;
      currentStep: number;
    };
  }> {
    await this.financialDeadline.processPendingFinancialDeadlines();

    // 1. Validate document and user
    const document = await this.validateDocumentForSubmission(
      userId,
      data.documentId,
    );

    // 2. Validate student has signature
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { signatureUrl: true },
    });

    if (!user || !user.signatureUrl) {
      throw new BadRequestException(
        'You must upload your signature before submitting a document',
      );
    }

    // 3. Validate selected faculty
    await this.validateSelectedFaculty(data.selectedFacultyIds);

    // 4. Generate workflow steps
    const workflowSteps = this.slotGenerator.generateWorkflowSteps(
      data.selectedFacultyIds,
      document.type,
    );

    // 5. Generate slot keys (no coordinates)
    const slots = this.slotGenerator.generateSlots(
      data.selectedFacultyIds.length,
      data.needsDirectorSignature,
      document.type,
    );

    // 6. Download current PDF from S3 (student signature already embedded during draft save)
    const pdfBuffer = await this.downloadPdfFromS3(document.pdfUrl);

    // 7. Detect all signature anchors in the PDF (TRUE ANCHOR DETECTION)
    const anchorPositions =
      await this.anchorLocator.findAnchorPositions(pdfBuffer);

    // 8. Validate that all required slot anchors exist (student_signature excluded — already embedded)
    const requiredAnchors = slots.map((s) => s.slotKey);
    await this.anchorLocator.validateRequiredAnchors(
      pdfBuffer,
      requiredAnchors,
    );

    // 9. Map coordinates to slots
    const slotsWithCoordinates = slots.map((slot) => {
      const position = anchorPositions.get(slot.slotKey);
      if (!position) {
        throw new NotFoundException(
          `Anchor '${slot.slotKey}' not found in PDF. Template may be corrupted.`,
        );
      }

      return {
        ...slot,
        page: position.page,
        x: position.x,
        y: position.y,
        width: position.width,
        height: position.height,
      };
    });

    // Student signature is already embedded in the saved draft PDF.
    // There is no content change at submission time, so keep the existing PDF key
    // and avoid a redundant S3 upload/download cycle here.
    const currentPdfKey = document.pdfUrl;

    // 11. Update database (TRANSACTION - no S3 or audit inside)
    const updatedDocument = await this.prisma.$transaction(
      async (tx) => {
        let facultyIndex = 0;

        // Remove any placeholder steps/slots created during draft creation
        await tx.documentFlowStep.deleteMany({
          where: { documentId: data.documentId },
        });
        await tx.documentSlot.deleteMany({
          where: { documentId: data.documentId },
        });

        // Bulk-create workflow steps with faculty assignments
        await tx.documentFlowStep.createMany({
          data: workflowSteps.map((step) => {
            const assignedUserId =
              step.assignedRole === UserRole.FACULTY
                ? (data.selectedFacultyIds[facultyIndex++] ?? null)
                : null;

            return {
              documentId: data.documentId,
              stepOrder: step.stepOrder,
              assignedRole: step.assignedRole,
              assignedUserId,
            };
          }),
        });

        // Bulk-create signature slots with detected coordinates
        await tx.documentSlot.createMany({
          data: slotsWithCoordinates.map((slot) => ({
            documentId: data.documentId,
            slotKey: slot.slotKey,
            assignedStep: slot.assignedStep,
            slotType: 'SIGNATURE' as const,
            page: slot.page,
            x: slot.x,
            y: slot.y,
            width: slot.width,
            height: slot.height,
          })),
        });

        // Update document status
        return tx.document.update({
          where: { id: data.documentId },
          data: {
            status: DocumentStatus.IN_PROGRESS,
            currentStep: 1,
            pdfUrl: currentPdfKey,
            submittedAt:
              document.type === DocumentType.FINANCIAL ? new Date() : undefined,
            updatedAt: new Date(),
          },
          select: {
            id: true,
            status: true,
            currentStep: true,
            title: true,
          },
        });
      },
      { timeout: 15000 },
    );

    // 12. Create audit log (OUTSIDE transaction)
    await this.audit.log({
      userId,
      action:
        document.type === DocumentType.FINANCIAL
          ? AuditAction.FINANCIAL_SUBMITTED
          : AuditAction.SUBMITTED,
      documentId: data.documentId,
      meta: {
        title: updatedDocument.title,
        facultyCount: data.selectedFacultyIds.length,
        needsDirector: data.needsDirectorSignature,
        documentType: document.type,
      },
    });

    const leaveAdjustedDocument =
      await this.facultyLeaveWorkflow.processCurrentStepIfFacultyOnLeave(
        data.documentId,
      );

    await this.facultyLeaveWorkflow.notifyCurrentStepAuthority(
      leaveAdjustedDocument.documentId,
    );

    return {
      message: 'Document submitted successfully for approval workflow',
      document: {
        id: leaveAdjustedDocument.documentId,
        status: leaveAdjustedDocument.status,
        currentStep: leaveAdjustedDocument.currentStep,
      },
    };
  }

  /**
   * Validate document exists and is in DRAFT status
   */
  private async validateDocumentForSubmission(
    userId: string,
    documentId: string,
  ): Promise<{
    id: string;
    type: DocumentType;
    status: DocumentStatus;
    createdById: string;
    pdfUrl: string;
    metadata: any;
    deadlineAt: Date | null;
    extendedDeadlineAt: Date | null;
    isDeadlineExtended: boolean;
    submittedAt: Date | null;
  }> {
    const document = await this.prisma.document.findUnique({
      where: { id: documentId },
      select: {
        id: true,
        type: true,
        status: true,
        createdById: true,
        pdfUrl: true,
        metadata: true,
        deadlineAt: true,
        extendedDeadlineAt: true,
        isDeadlineExtended: true,
        submittedAt: true,
      },
    });

    if (!document) {
      throw new NotFoundException('Document not found');
    }

    if (document.createdById !== userId) {
      throw new ForbiddenException(
        'You do not have permission to submit this document',
      );
    }

    if (document.status !== DocumentStatus.DRAFT) {
      throw new BadRequestException(
        `Document cannot be submitted. Current status: ${document.status}`,
      );
    }

    if (!document.pdfUrl) {
      throw new BadRequestException('Document PDF is missing');
    }

    if (document.type === DocumentType.PROPOSAL) {
      const meta = document.metadata as Record<string, any> | null;
      if (meta?.scheduleDateRaw) {
        const eventDate = new Date(meta.scheduleDateRaw + 'T00:00:00');
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        const minDate = new Date(today);
        minDate.setDate(minDate.getDate() + 0); //FIXIT: Change to 15 when testing is done
        if (eventDate < minDate) {
          throw new BadRequestException(
            'Event date must be at least 15 days from today. Please edit the document and update the date.',
          );
        }
      }
    }

    if (document.type === DocumentType.FINANCIAL) {
      const deadline = this.financialDeadline.getDeadlineSnapshot(document);
      if (deadline.isExpired) {
        throw new BadRequestException(
          'Financial approval deadline has expired. The club has been or will be deactivated.',
        );
      }
    }

    return { ...document, pdfUrl: document.pdfUrl };
  }

  /**
   * Validate selected faculty exist and are active
   */
  private async validateSelectedFaculty(facultyIds: string[]): Promise<void> {
    if (!facultyIds || facultyIds.length === 0) {
      throw new BadRequestException('At least one faculty must be selected');
    }

    const faculty = await this.prisma.user.findMany({
      where: {
        id: { in: facultyIds },
        role: UserRole.FACULTY,
        isActive: true,
      },
      select: { id: true },
    });

    if (faculty.length !== facultyIds.length) {
      throw new BadRequestException(
        'One or more selected faculty are invalid or inactive',
      );
    }
  }

  /**
   * Download PDF from S3 (direct SDK call — no signed URL indirection)
   */
  private async downloadPdfFromS3(s3Key: string): Promise<Uint8Array> {
    try {
      return await this.s3.getFileBuffer(s3Key);
    } catch (error) {
      throw new BadRequestException(
        `Failed to download PDF from S3: ${error instanceof Error ? error.message : 'Unknown error'}`,
      );
    }
  }

  /**
   * Download signature image from S3 (direct SDK call)
   */
  private async downloadSignature(s3Key: string): Promise<Uint8Array> {
    try {
      return await this.s3.getFileBuffer(s3Key);
    } catch (error) {
      throw new BadRequestException(
        `Failed to download signature: ${error instanceof Error ? error.message : 'Unknown error'}`,
      );
    }
  }
}
