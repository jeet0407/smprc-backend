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
import { FacultyLeaveWorkflowService } from './faculty-leave-workflow.service';
import {
  resolveActiveDocumentQueries,
  toDocumentMetadataJsonValue,
} from './document-query-metadata';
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
    private readonly facultyLeaveWorkflow: FacultyLeaveWorkflowService,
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
        proposalId: true,
        totalAmount: true,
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
    const [pdfBuffer, signatureBuffer] = await Promise.all([
      this.downloadPdfFromS3(document.pdfUrl),
      this.downloadSignature(user.signatureUrl),
    ]);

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
      const actedAt = new Date();

      // Update current step
      await tx.documentFlowStep.update({
        where: { id: currentStep.id },
        data: {
          status: StepStatus.APPROVED,
          assignedUserId: userId, // Record who approved
          feedback: feedback || null,
          actedAt,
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

      let financialBudgetAdjustment: {
        estimatedAmount: number;
        actualAmount: number;
        adjustmentAmount: number;
      } | null = null;

      if (
        document.type === DocumentType.FINANCIAL &&
        isLastStep &&
        currentStep.assignedRole === UserRole.DEAN_SW
      ) {
        financialBudgetAdjustment = await this.reconcileFinancialBudget(
          tx,
          document,
        );
      }

      // Update document
      const updated = await tx.document.update({
        where: { id: documentId },
        data: {
          status: newStatus,
          currentStep: nextStep,
          pdfUrl: newPdfKey,
          metadata: toDocumentMetadataJsonValue(
            resolveActiveDocumentQueries(
              document.metadata,
              currentStep.stepOrder,
              'APPROVED',
              actedAt,
            ),
          ),
          updatedAt: new Date(),
        },
        select: {
          id: true,
          status: true,
          currentStep: true,
          title: true,
        },
      });

      return {
        ...updated,
        financialBudgetAdjustment,
      };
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

    if (
      document.type === DocumentType.FINANCIAL &&
      isLastStep &&
      currentStep.assignedRole === UserRole.DEAN_SW &&
      updatedDocument.financialBudgetAdjustment &&
      updatedDocument.financialBudgetAdjustment.adjustmentAmount !== 0
    ) {
      const { estimatedAmount, actualAmount, adjustmentAmount } =
        updatedDocument.financialBudgetAdjustment;
      await this.audit.log({
        userId,
        action:
          adjustmentAmount > 0
            ? AuditAction.BUDGET_DEDUCTED
            : AuditAction.BUDGET_UNLOCKED,
        documentId,
        meta: {
          clubId: document.clubId,
          title: document.title,
          reason: 'Financial approval actual spend reconciliation',
          estimatedAmount,
          actualAmount,
          adjustmentAmount,
          adjustedField: 'allocatedSpent',
        },
      });
    }

    const leaveAdjustedDocument =
      await this.facultyLeaveWorkflow.processCurrentStepIfFacultyOnLeave(
        documentId,
      );

    await this.facultyLeaveWorkflow.notifyCurrentStepAuthority(
      leaveAdjustedDocument.documentId,
    );

    return {
      message:
        leaveAdjustedDocument.status === DocumentStatus.APPROVED
          ? 'Document approved successfully. Workflow complete!'
          : 'Document approved. Moved to next step.',
      document: {
        id: leaveAdjustedDocument.documentId,
        status: leaveAdjustedDocument.status,
        currentStep: leaveAdjustedDocument.currentStep,
        isComplete: leaveAdjustedDocument.status === DocumentStatus.APPROVED,
      },
    };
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
   * Reconcile club budget after final financial approval.
   * Proposal approval already booked the estimated spend into allocatedSpent.
   * Financial approval reconciles allocatedSpent by the difference.
   */
  private async reconcileFinancialBudget(
    tx: Prisma.TransactionClient,
    document: {
      clubId: string;
      proposalId: string | null;
      totalAmount: Prisma.Decimal | null;
    },
  ): Promise<{
    estimatedAmount: number;
    actualAmount: number;
    adjustmentAmount: number;
  } | null> {
    if (!document.proposalId || document.totalAmount === null) {
      return null;
    }

    const [proposal, club] = await Promise.all([
      tx.document.findUnique({
        where: { id: document.proposalId },
        select: {
          metadata: true,
        },
      }),
      tx.club.findUnique({
        where: { id: document.clubId },
        select: {
          allocatedBudget: true,
          allocatedSpent: true,
        },
      }),
    ]);

    if (!proposal || !club) {
      throw new NotFoundException('Linked proposal or club not found');
    }

    const meta = (proposal.metadata as Record<string, unknown>) || {};
    const officeUse = (meta.officeUse as Record<string, unknown>) || {};
    const estimatedAmount =
      Number(officeUse.proposedFromSponsor ?? 0) +
      Number(officeUse.proposedFromAllocated ?? 0);
    const actualAmount = Number(document.totalAmount);
    const adjustmentAmount = actualAmount - estimatedAmount;

    if (adjustmentAmount === 0) {
      return { estimatedAmount, actualAmount, adjustmentAmount };
    }

    if (adjustmentAmount > 0) {
      const availableAllocated =
        Number(club.allocatedBudget) - Number(club.allocatedSpent);

      if (adjustmentAmount > availableAllocated) {
        throw new BadRequestException(
          `Insufficient allocated budget for financial adjustment. Available: Rs ${availableAllocated.toLocaleString('en-IN')}, Required: Rs ${adjustmentAmount.toLocaleString('en-IN')}`,
        );
      }

      await tx.club.update({
        where: { id: document.clubId },
        data: {
          allocatedSpent: { increment: adjustmentAmount },
        },
      });
    } else {
      await tx.club.update({
        where: { id: document.clubId },
        data: {
          allocatedSpent: { decrement: Math.abs(adjustmentAmount) },
        },
      });
    }

    return { estimatedAmount, actualAmount, adjustmentAmount };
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
