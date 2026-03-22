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
import {
  SignatureEmbeddingService,
  SignatureCoordinates,
} from './signature-embedding.service';
import { SlotGeneratorService } from './slot-generator.service';
import {
  DocumentStatus,
  StepStatus,
  UserRole,
  AuditAction,
  Prisma,
  DocumentType,
} from '@prisma/client';

@Injectable()
export class ApprovalService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly s3: S3Service,
    private readonly audit: AuditService,
    private readonly email: EmailService,
    private readonly signatureEmbedding: SignatureEmbeddingService,
    private readonly slotGenerator: SlotGeneratorService,
  ) {}

  /**
   * Approve a document at the current workflow step
   * Embeds approver's signature and advances workflow
   *
   * @param userId - Approver's user ID
   * @param documentId - Document to approve
   * @param feedback - Optional approval feedback
   */
  async approveDocument(
    userId: string,
    documentId: string,
    feedback?: string,
  ): Promise<{
    message: string;
    document: {
      id: string;
      status: DocumentStatus;
      currentStep: number;
      isComplete: boolean;
    };
  }> {
    // 1. Get user details
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        role: true,
        signatureUrl: true,
        name: true,
      },
    });

    if (!user) {
      throw new NotFoundException('User not found');
    }

    if (!user.signatureUrl) {
      throw new BadRequestException(
        'You must upload your signature before approving documents',
      );
    }

    // 2. Get document with current step
    const document = await this.prisma.document.findUnique({
      where: { id: documentId },
      select: {
        id: true,
        type: true,
        status: true,
        currentStep: true,
        pdfUrl: true,
        title: true,
        clubId: true,
        metadata: true,
        steps: {
          where: { stepOrder: { lte: 100 } }, // Get all steps
          orderBy: { stepOrder: 'asc' },
          select: {
            id: true,
            stepOrder: true,
            assignedRole: true,
            assignedUserId: true,
            status: true,
          },
        },
        slots: {
          select: {
            slotKey: true,
            assignedStep: true,
          },
        },
      },
    });

    if (!document) {
      throw new NotFoundException('Document not found');
    }

    if (document.status !== DocumentStatus.IN_PROGRESS) {
      throw new BadRequestException(
        `Document cannot be approved. Current status: ${document.status}`,
      );
    }

    // 3. Find current step
    const currentStep = document.steps.find(
      (s) => s.stepOrder === document.currentStep,
    );

    if (!currentStep) {
      throw new NotFoundException('Current workflow step not found');
    }

    // 4. Verify user has permission to approve this step
    this.verifyApprovalPermission(user, currentStep);

    if (currentStep.status !== StepStatus.PENDING) {
      throw new BadRequestException(
        `Step has already been processed. Status: ${currentStep.status}`,
      );
    }

    // 5. Get slot key for this step
    const facultyCount = document.steps.filter(
      (s) => s.assignedRole === UserRole.FACULTY,
    ).length;
    const slotKey = this.slotGenerator.getSlotKeyForStep(
      currentStep.stepOrder,
      currentStep.assignedRole,
      facultyCount,
      document.type,
    );

    // 6. Get signature slot coordinates from database
    const slot = await this.prisma.documentSlot.findFirst({
      where: {
        documentId: documentId,
        slotKey: slotKey,
      },
    });

    if (!slot) {
      throw new NotFoundException(
        `Signature slot '${slotKey}' not found for document ${documentId}. Document may be corrupted.`,
      );
    }

    // 7. Download current PDF
    if (!document.pdfUrl) {
      throw new BadRequestException('Document PDF is missing');
    }
    const pdfBuffer = await this.downloadPdfFromS3(document.pdfUrl);

    // 8. Download signature
    const signatureBuffer = await this.downloadSignature(user.signatureUrl);

    // 9. Prepare signature coordinates from slot
    const signatureCoords: SignatureCoordinates = {
      page: slot.page,
      x: slot.x,
      y: slot.y,
      width: slot.width,
      height: slot.height,
    };

    // 10. Embed signature at stored coordinates
    const signedPdfBuffer =
      await this.signatureEmbedding.embedSignatureAtCoordinates(
        pdfBuffer,
        signatureBuffer,
        signatureCoords,
      );

    // 11. Upload signed PDF to S3
    const newPdfKey = await this.uploadPdfToS3(
      signedPdfBuffer,
      `${documentId}_step${currentStep.stepOrder}.pdf`,
    );

    // 12. Calculate next step
    const totalSteps = document.steps.length;
    const isLastStep = currentStep.stepOrder === totalSteps;
    const nextStep = isLastStep ? totalSteps : document.currentStep + 1;
    const newStatus = isLastStep
      ? DocumentStatus.APPROVED
      : DocumentStatus.IN_PROGRESS;

    // 13. Update database (TRANSACTION - no S3 or audit)
    const updatedDocument = await this.prisma.$transaction(async (tx) => {
      // Update current step
      await tx.documentFlowStep.update({
        where: { id: currentStep.id },
        data: {
          status: StepStatus.APPROVED,
          assignedUserId: userId, // Record who approved
          feedback: feedback || null,
          actedAt: new Date(),
        },
      });

      // Budget locking: when OFFICE_CLERK approves, reserve proposed amounts
      if (
        document.type === DocumentType.PROPOSAL &&
        currentStep.assignedRole === UserRole.OFFICE_CLERK
      ) {
        await this.lockBudget(tx, document);
      }

      // Budget deduction: when DEAN_SW approves (last step), deduct locked amounts
      if (
        document.type === DocumentType.PROPOSAL &&
        isLastStep &&
        currentStep.assignedRole === UserRole.DEAN_SW
      ) {
        await this.deductBudget(tx, document);
      }

      // Update document
      return tx.document.update({
        where: { id: documentId },
        data: {
          status: newStatus,
          currentStep: nextStep,
          pdfUrl: newPdfKey,
          updatedAt: new Date(),
        },
        select: {
          id: true,
          status: true,
          currentStep: true,
          title: true,
        },
      });
    });

    // 12. Delete old PDF from S3 (after successful transaction)
    if (document.pdfUrl && document.pdfUrl !== newPdfKey) {
      try {
        await this.s3.deleteFile(document.pdfUrl);
      } catch (error) {
        console.error('Failed to delete old PDF:', error);
        // Non-critical, continue
      }
    }

    // 13. Create audit log (OUTSIDE transaction)
    await this.audit.log({
      userId,
      action:
        document.type === DocumentType.FINANCIAL
          ? AuditAction.FINANCIAL_APPROVED
          : AuditAction.APPROVED,
      documentId,
      meta: {
        title: updatedDocument.title,
        stepOrder: currentStep.stepOrder,
        stepName: this.slotGenerator.getStepName(
          currentStep.stepOrder,
          facultyCount,
          document.type,
        ),
        feedback: feedback || null,
        isComplete: isLastStep,
        documentType: document.type,
      },
    });

    // Budget audit logging
    if (
      document.type === DocumentType.PROPOSAL &&
      currentStep.assignedRole === UserRole.OFFICE_CLERK
    ) {
      const meta = (document.metadata as Record<string, unknown>) || {};
      const officeUse = (meta.officeUse as Record<string, unknown>) || {};
      await this.audit.log({
        userId,
        action: AuditAction.BUDGET_LOCKED,
        documentId,
        meta: {
          clubId: document.clubId,
          title: document.title,
          proposedFromSponsor: Number(officeUse.proposedFromSponsor ?? 0),
          proposedFromAllocated: Number(officeUse.proposedFromAllocated ?? 0),
        },
      });
    }

    if (
      document.type === DocumentType.PROPOSAL &&
      isLastStep &&
      currentStep.assignedRole === UserRole.DEAN_SW
    ) {
      const meta = (document.metadata as Record<string, unknown>) || {};
      const officeUse = (meta.officeUse as Record<string, unknown>) || {};
      await this.audit.log({
        userId,
        action: AuditAction.BUDGET_DEDUCTED,
        documentId,
        meta: {
          clubId: document.clubId,
          title: document.title,
          deductedFromSponsor: Number(officeUse.proposedFromSponsor ?? 0),
          deductedFromAllocated: Number(officeUse.proposedFromAllocated ?? 0),
        },
      });
    }

    // 14. Notify next faculty via email if the next step is assigned to a faculty (non-blocking)
    if (!isLastStep) {
      const nextStepData = document.steps.find((s) => s.stepOrder === nextStep);
      if (
        nextStepData &&
        nextStepData.assignedRole === UserRole.FACULTY &&
        nextStepData.assignedUserId
      ) {
        this.notifyNextFaculty(
          documentId,
          nextStepData.assignedUserId,
          updatedDocument.title,
        ).catch((err) =>
          console.error('Failed to send faculty notification email:', err),
        );
      }
    }

    return {
      message: isLastStep
        ? 'Document approved successfully. Workflow complete!'
        : 'Document approved. Moved to next step.',
      document: {
        id: updatedDocument.id,
        status: updatedDocument.status,
        currentStep: updatedDocument.currentStep,
        isComplete: isLastStep,
      },
    };
  }

  /**
   * Notify the next faculty member in the workflow via email
   */
  private async notifyNextFaculty(
    documentId: string,
    facultyId: string,
    documentTitle: string,
  ): Promise<void> {
    const [faculty, document] = await Promise.all([
      this.prisma.user.findUnique({
        where: { id: facultyId },
        select: { email: true, name: true },
      }),
      this.prisma.document.findUnique({
        where: { id: documentId },
        select: {
          club: { select: { name: true } },
          createdBy: { select: { name: true } },
        },
      }),
    ]);

    if (!faculty?.email) return;

    await this.email.sendNewDocumentNotification({
      to: faculty.email,
      facultyName: faculty.name || 'Faculty',
      documentTitle,
      clubName: document?.club?.name || 'Unknown Club',
      submittedBy: document?.createdBy?.name || 'Unknown',
      documentId,
    });
  }

  /**
   * Lock (reserve) budget amounts when OFFICE_CLERK approves
   */
  private async lockBudget(
    tx: Prisma.TransactionClient,
    document: { clubId: string; metadata: unknown },
  ): Promise<void> {
    const meta = (document.metadata as Record<string, unknown>) || {};
    const officeUse = (meta.officeUse as Record<string, unknown>) || {};
    const proposedFromSponsor = Number(officeUse.proposedFromSponsor ?? 0);
    const proposedFromAllocated = Number(officeUse.proposedFromAllocated ?? 0);

    if (proposedFromSponsor <= 0 && proposedFromAllocated <= 0) return;

    const club = await tx.club.findUnique({
      where: { id: document.clubId },
    });

    if (!club) throw new NotFoundException('Club not found');

    // Validate sufficient budget
    const availableSponsor =
      Number(club.sponsorBudget) - Number(club.lockedSponsor);
    const availableAllocated =
      Number(club.allocatedBudget) -
      Number(club.allocatedSpent) -
      Number(club.lockedAllocated);

    if (proposedFromSponsor > availableSponsor) {
      throw new BadRequestException(
        `Insufficient sponsor budget. Available: Rs ${availableSponsor.toLocaleString('en-IN')}, Requested: Rs ${proposedFromSponsor.toLocaleString('en-IN')}`,
      );
    }

    if (proposedFromAllocated > availableAllocated) {
      throw new BadRequestException(
        `Insufficient allocated budget. Available: Rs ${availableAllocated.toLocaleString('en-IN')}, Requested: Rs ${proposedFromAllocated.toLocaleString('en-IN')}`,
      );
    }

    await tx.club.update({
      where: { id: document.clubId },
      data: {
        lockedSponsor: { increment: proposedFromSponsor },
        lockedAllocated: { increment: proposedFromAllocated },
      },
    });
  }

  /**
   * Deduct locked budget amounts when DEAN_SW gives final approval
   */
  private async deductBudget(
    tx: Prisma.TransactionClient,
    document: { clubId: string; metadata: unknown },
  ): Promise<void> {
    const meta = (document.metadata as Record<string, unknown>) || {};
    const officeUse = (meta.officeUse as Record<string, unknown>) || {};
    const proposedFromSponsor = Number(officeUse.proposedFromSponsor ?? 0);
    const proposedFromAllocated = Number(officeUse.proposedFromAllocated ?? 0);

    if (proposedFromSponsor <= 0 && proposedFromAllocated <= 0) return;

    await tx.club.update({
      where: { id: document.clubId },
      data: {
        // Deduct from actual budgets
        sponsorBudget: { decrement: proposedFromSponsor },
        allocatedSpent: { increment: proposedFromAllocated },
        // Release the lock
        lockedSponsor: { decrement: proposedFromSponsor },
        lockedAllocated: { decrement: proposedFromAllocated },
      },
    });
  }

  /**
   * Verify user has permission to approve the current step
   */
  private verifyApprovalPermission(
    user: { id: string; role: UserRole },
    step: { assignedRole: UserRole; assignedUserId: string | null },
  ): void {
    // Role must match
    if (user.role !== step.assignedRole) {
      throw new ForbiddenException(
        `You do not have permission to approve this step. Required role: ${step.assignedRole}`,
      );
    }

    // For faculty steps, user must be the assigned faculty
    if (step.assignedRole === UserRole.FACULTY) {
      if (step.assignedUserId !== user.id) {
        throw new ForbiddenException(
          'You are not the assigned faculty for this step',
        );
      }
    }

    // For office roles, any user with that role can approve
    // (OFFICE_CLERK, CHAIRMAN_F_SW, ASSOCIATE_DEAN_SW, DEAN_SW)
  }

  /**
   * Download PDF from S3 (direct SDK call — no signed URL indirection)
   */
  private async downloadPdfFromS3(s3Key: string): Promise<Uint8Array> {
    try {
      return await this.s3.getFileBuffer(s3Key);
    } catch (error) {
      throw new BadRequestException(
        `Failed to download PDF: ${error instanceof Error ? error.message : 'Unknown error'}`,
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

  /**
   * Upload PDF to S3
   */
  private async uploadPdfToS3(
    pdfBuffer: Uint8Array,
    filename: string,
  ): Promise<string> {
    try {
      const multerFile: Express.Multer.File = {
        buffer: Buffer.from(pdfBuffer),
        mimetype: 'application/pdf',
        originalname: filename,
        size: pdfBuffer.length,
        fieldname: 'document',
        encoding: '7bit',
        stream: null as never,
        destination: '',
        filename,
        path: '',
      };

      return await this.s3.uploadDocument(multerFile);
    } catch (error) {
      throw new BadRequestException(
        `Failed to upload PDF: ${error instanceof Error ? error.message : 'Unknown error'}`,
      );
    }
  }
}
