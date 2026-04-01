import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../../audit/audit.service';
import { EmailService } from '../../email/email.service';
import { SlotGeneratorService } from './slot-generator.service';
import { FinancialDeadlineService } from './financial-deadline.service';
import {
  resolveActiveDocumentQueries,
  toDocumentMetadataJsonValue,
} from './document-query-metadata';
import {
  DocumentStatus,
  StepStatus,
  UserRole,
  AuditAction,
  DocumentType,
} from '@prisma/client';

@Injectable()
export class RejectionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly emailService: EmailService,
    private readonly slotGenerator: SlotGeneratorService,
    private readonly financialDeadline: FinancialDeadlineService,
  ) {}

  /**
   * Reject a document at the current workflow step
   * Does NOT modify PDF - only updates database
   * Feedback is REQUIRED for rejection
   *
   * @param userId - Rejector's user ID
   * @param documentId - Document to reject
   * @param feedback - REQUIRED rejection reason
   */
  async rejectDocument(
    userId: string,
    documentId: string,
    feedback: string,
  ): Promise<{
    message: string;
    document: {
      id: string;
      status: DocumentStatus;
      rejectedAt: number; // step number where rejected
      rejectedBy: string; // step name
    };
  }> {
    await this.financialDeadline.processPendingFinancialDeadlines();

    // 1. Validate feedback is provided
    if (!feedback || feedback.trim().length === 0) {
      throw new BadRequestException(
        'Rejection feedback is required. Please provide a reason for rejection.',
      );
    }

    // 2. Get user details
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        role: true,
        name: true,
      },
    });

    if (!user) {
      throw new NotFoundException('User not found');
    }

    // 3. Get document with current step
    const document = await this.prisma.document.findUnique({
      where: { id: documentId },
      select: {
        id: true,
        type: true,
        status: true,
        currentStep: true,
        title: true,
        clubId: true,
        metadata: true,
        steps: {
          where: { stepOrder: { lte: 100 } },
          orderBy: { stepOrder: 'asc' },
          select: {
            id: true,
            stepOrder: true,
            assignedRole: true,
            assignedUserId: true,
            status: true,
          },
        },
      },
    });

    if (!document) {
      throw new NotFoundException('Document not found');
    }

    if (document.status !== DocumentStatus.IN_PROGRESS) {
      throw new BadRequestException(
        `Document cannot be rejected. Current status: ${document.status}`,
      );
    }

    // 4. Find current step
    const currentStep = document.steps.find(
      (s) => s.stepOrder === document.currentStep,
    );

    if (!currentStep) {
      throw new NotFoundException('Current workflow step not found');
    }

    // 5. Verify user has permission to reject this step
    this.verifyRejectionPermission(user, currentStep);

    if (currentStep.status !== StepStatus.PENDING) {
      throw new BadRequestException(
        `Step has already been processed. Status: ${currentStep.status}`,
      );
    }

    // 6. Calculate step name for logging
    const facultyCount = document.steps.filter(
      (s) => s.assignedRole === UserRole.FACULTY,
    ).length;
    const stepName = this.slotGenerator.getStepName(
      currentStep.stepOrder,
      facultyCount,
      document.type,
    );

    // 7. Update database (TRANSACTION - no PDF modification)
    // Check if budget was locked (OFFICE_CLERK step was already APPROVED)
    const officeClerkStep =
      document.type === DocumentType.PROPOSAL
        ? document.steps.find(
            (s) =>
              s.assignedRole === UserRole.OFFICE_CLERK &&
              s.status === StepStatus.APPROVED,
          )
        : null;
    const budgetWasLocked = !!officeClerkStep;

    const updatedDocument = await this.prisma.$transaction(async (tx) => {
      const actedAt = new Date();

      // Update current step to REJECTED
      await tx.documentFlowStep.update({
        where: { id: currentStep.id },
        data: {
          status: StepStatus.REJECTED,
          assignedUserId: userId, // Record who rejected
          feedback: feedback.trim(),
          actedAt,
        },
      });

      // Unlock budget if it was locked by OFFICE_CLERK
      if (budgetWasLocked) {
        const meta = (document.metadata as Record<string, unknown>) || {};
        const officeUse = (meta.officeUse as Record<string, unknown>) || {};
        const proposedFromSponsor = Number(officeUse.proposedFromSponsor ?? 0);
        const proposedFromAllocated = Number(
          officeUse.proposedFromAllocated ?? 0,
        );

        if (proposedFromSponsor > 0 || proposedFromAllocated > 0) {
          await tx.club.update({
            where: { id: document.clubId },
            data: {
              lockedSponsor: { decrement: proposedFromSponsor },
              lockedAllocated: { decrement: proposedFromAllocated },
            },
          });
        }
      }

      // Update document status to REJECTED
      return tx.document.update({
        where: { id: documentId },
        data: {
          status: DocumentStatus.REJECTED,
          metadata: toDocumentMetadataJsonValue(
            resolveActiveDocumentQueries(
              document.metadata,
              currentStep.stepOrder,
              'REJECTED',
              actedAt,
            ),
          ),
          updatedAt: new Date(),
          // currentStep remains unchanged - shows where it was rejected
        },
        select: {
          id: true,
          status: true,
          currentStep: true,
          title: true,
        },
      });
    });

    if (document.type === DocumentType.FINANCIAL) {
      await this.financialDeadline.resumeFinancialAfterRejection(
        documentId,
        userId,
      );
    }

    // 8. Create audit log (OUTSIDE transaction)
    await this.audit.log({
      userId,
      action:
        document.type === DocumentType.FINANCIAL
          ? AuditAction.FINANCIAL_REJECTED
          : AuditAction.REJECTED,
      documentId,
      meta: {
        title: updatedDocument.title,
        stepOrder: currentStep.stepOrder,
        stepName,
        feedback: feedback.trim(),
        rejectedBy: user.name,
      },
    });

    // 9. Send rejection email to club (fire and forget)
    this.sendRejectionEmailToClub(
      document.clubId,
      updatedDocument.title,
      user.name,
      feedback.trim(),
      documentId,
    ).catch((err) => console.error('Rejection email failed:', err));

    // Budget unlock audit
    if (budgetWasLocked) {
      const meta = (document.metadata as Record<string, unknown>) || {};
      const officeUse = (meta.officeUse as Record<string, unknown>) || {};
      const proposedFromSponsor = Number(officeUse.proposedFromSponsor ?? 0);
      const proposedFromAllocated = Number(
        officeUse.proposedFromAllocated ?? 0,
      );

      if (proposedFromSponsor > 0 || proposedFromAllocated > 0) {
        await this.audit.log({
          userId,
          action: AuditAction.BUDGET_UNLOCKED,
          documentId,
          meta: {
            clubId: document.clubId,
            title: document.title,
            unlockedFromSponsor: proposedFromSponsor,
            unlockedFromAllocated: proposedFromAllocated,
            reason: 'Document rejected',
          },
        });
      }
    }

    return {
      message: 'Document rejected successfully',
      document: {
        id: updatedDocument.id,
        status: updatedDocument.status,
        rejectedAt: currentStep.stepOrder,
        rejectedBy: stepName,
      },
    };
  }

  /**
   * Send rejection notification email to the club that created the document
   */
  private async sendRejectionEmailToClub(
    clubId: string,
    documentTitle: string,
    rejectedByFacultyName: string,
    feedback: string,
    documentId: string,
  ): Promise<void> {
    const club = await this.prisma.club.findUnique({
      where: { id: clubId },
      select: { name: true, email: true },
    });

    if (!club || !club.email) {
      console.error(
        'Club email not found for rejection notification, clubId:',
        clubId,
      );
      return;
    }

    await this.emailService.sendDocumentRejectionEmail({
      to: club.email,
      clubName: club.name,
      documentTitle,
      rejectedByFacultyName,
      feedback,
      documentId,
    });
  }

  /**
   * Verify user has permission to reject the current step
   * Same logic as approval permission
   */
  private verifyRejectionPermission(
    user: { id: string; role: UserRole },
    step: { assignedRole: UserRole; assignedUserId: string | null },
  ): void {
    // Role must match
    if (user.role !== step.assignedRole) {
      throw new ForbiddenException(
        `You do not have permission to reject this step. Required role: ${step.assignedRole}`,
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

    // For office roles, any user with that role can reject
  }

  /**
   * Get rejection details for a document
   * Helper method to retrieve rejection information
   */
  async getRejectionDetails(documentId: string): Promise<{
    isRejected: boolean;
    rejectedStep?: {
      stepOrder: number;
      stepName: string;
      feedback: string;
      rejectedBy: string;
      rejectedAt: Date;
    };
  } | null> {
    const document = await this.prisma.document.findUnique({
      where: { id: documentId },
      select: {
        type: true,
        status: true,
        steps: {
          where: { status: StepStatus.REJECTED },
          select: {
            stepOrder: true,
            assignedRole: true,
            feedback: true,
            actedAt: true,
            assignedUser: {
              select: {
                name: true,
              },
            },
          },
          take: 1, // Should only be one rejected step
        },
      },
    });

    if (!document) {
      return null;
    }

    if (document.status !== DocumentStatus.REJECTED) {
      return { isRejected: false };
    }

    const rejectedStep = document.steps[0];
    if (!rejectedStep) {
      return { isRejected: true }; // Rejected but no step info (shouldn't happen)
    }

    // Calculate faculty count for step name
    const facultyCount = await this.prisma.documentFlowStep.count({
      where: {
        documentId,
        assignedRole: UserRole.FACULTY,
      },
    });

    return {
      isRejected: true,
      rejectedStep: {
        stepOrder: rejectedStep.stepOrder,
        stepName: this.slotGenerator.getStepName(
          rejectedStep.stepOrder,
          facultyCount,
          document.type,
        ),
        feedback: rejectedStep.feedback || 'No feedback provided',
        rejectedBy: rejectedStep.assignedUser?.name || 'Unknown',
        rejectedAt: rejectedStep.actedAt || new Date(),
      },
    };
  }
}
