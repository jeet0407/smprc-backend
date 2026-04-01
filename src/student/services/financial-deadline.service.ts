import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import {
  AuditAction,
  DocumentStatus,
  DocumentType,
  Prisma,
} from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../../audit/audit.service';
import { EmailService } from '../../email/email.service';

const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;
const FIVE_DAYS_MS = 5 * 24 * 60 * 60 * 1000;
const THREE_DAYS_MS = 3 * 24 * 60 * 60 * 1000;
const PROCESS_INTERVAL_MS = 60 * 60 * 1000;

export type FinancialDeadlineState =
  | 'RUNNING'
  | 'PAUSED'
  | 'EXPIRED'
  | 'COMPLETED';

export interface FinancialDeadlineSnapshot {
  state: FinancialDeadlineState;
  deadlineAt: Date | null;
  extendedDeadlineAt: Date | null;
  isDeadlineExtended: boolean;
  isExpired: boolean;
  isPaused: boolean;
  daysLeft: number;
  remainingMs: number;
}

type FinancialDeadlineDocument = {
  status: DocumentStatus;
  deadlineAt: Date | null;
  extendedDeadlineAt: Date | null;
  isDeadlineExtended: boolean;
  submittedAt: Date | null;
};

@Injectable()
export class FinancialDeadlineService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(FinancialDeadlineService.name);
  private intervalHandle: NodeJS.Timeout | null = null;
  private isProcessing = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly email: EmailService,
  ) {}

  onModuleInit() {
    void this.runDeadlineProcessor('startup');
    this.intervalHandle = setInterval(() => {
      void this.runDeadlineProcessor('interval');
    }, PROCESS_INTERVAL_MS);
  }

  onModuleDestroy() {
    if (this.intervalHandle) {
      clearInterval(this.intervalHandle);
      this.intervalHandle = null;
    }
  }

  async processPendingFinancialDeadlines() {
    await this.prisma.ensureConnection();
    await this.sendPendingReminderEmails();
    await this.autoDeactivateExpiredClubs();
  }

  private async runDeadlineProcessor(source: 'startup' | 'interval') {
    if (this.isProcessing) {
      this.logger.warn(
        `Skipped ${source} financial deadline scan because a previous run is still in progress.`,
      );
      return;
    }

    this.isProcessing = true;

    try {
      await this.processPendingFinancialDeadlines();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(
        `Financial deadline scan failed during ${source}. ${message}`,
      );
    } finally {
      this.isProcessing = false;
    }
  }

  async initializeFinancialDeadline(
    documentId: string,
    eventDate?: Date | null,
    tx?: Prisma.TransactionClient,
  ) {
    const client = tx ?? this.prisma;
    const deadlineAt =
      this.getInitialDeadlineFromEventDate(eventDate) ??
      new Date(Date.now() + THIRTY_DAYS_MS);

    return client.document.update({
      where: { id: documentId },
      data: {
        deadlineAt,
        extendedDeadlineAt: null,
        isDeadlineExtended: false,
        submittedAt: null,
      },
    });
  }

  getProposalDeadlineSnapshot(
    eventDate: Date | null,
  ): FinancialDeadlineSnapshot {
    return this.buildRunningSnapshot(
      this.getInitialDeadlineFromEventDate(eventDate),
    );
  }

  private getInitialDeadlineFromEventDate(eventDate?: Date | null) {
    if (!eventDate) {
      return null;
    }

    return new Date(eventDate.getTime() + THIRTY_DAYS_MS);
  }

  private buildRunningSnapshot(
    deadlineAt: Date | null,
    extendedDeadlineAt: Date | null = null,
    isDeadlineExtended = false,
  ): FinancialDeadlineSnapshot {
    if (!deadlineAt) {
      return {
        state: 'RUNNING',
        deadlineAt: null,
        extendedDeadlineAt,
        isDeadlineExtended,
        isExpired: false,
        isPaused: false,
        daysLeft: 0,
        remainingMs: 0,
      };
    }

    const remainingMs = Math.max(0, deadlineAt.getTime() - Date.now());
    const isExpired = remainingMs <= 0;

    return {
      state: isExpired ? 'EXPIRED' : 'RUNNING',
      deadlineAt,
      extendedDeadlineAt,
      isDeadlineExtended,
      isExpired,
      isPaused: false,
      daysLeft: isExpired ? 0 : Math.ceil(remainingMs / (24 * 60 * 60 * 1000)),
      remainingMs,
    };
  }

  async markFinancialSubmitted(
    documentId: string,
    tx?: Prisma.TransactionClient,
  ) {
    const client = tx ?? this.prisma;

    return client.document.update({
      where: { id: documentId },
      data: {
        submittedAt: new Date(),
      },
    });
  }

  async resumeFinancialAfterRejection(
    documentId: string,
    userId: string,
    tx?: Prisma.TransactionClient,
  ) {
    const client = tx ?? this.prisma;
    const now = new Date();
    const document = await client.document.findUnique({
      where: { id: documentId },
      select: {
        id: true,
        title: true,
        deadlineAt: true,
        submittedAt: true,
        isDeadlineExtended: true,
      },
    });

    if (!document?.deadlineAt || !document.submittedAt) {
      return {
        extensionApplied: false,
        deadlineAt: document?.deadlineAt ?? null,
      };
    }

    const pausedRemainingMs = Math.max(
      0,
      document.deadlineAt.getTime() - document.submittedAt.getTime(),
    );
    let newDeadlineAt = new Date(now.getTime() + pausedRemainingMs);
    let extensionApplied = false;

    if (!document.isDeadlineExtended && pausedRemainingMs <= THREE_DAYS_MS) {
      newDeadlineAt = new Date(newDeadlineAt.getTime() + FIVE_DAYS_MS);
      extensionApplied = true;
    }

    await client.document.update({
      where: { id: documentId },
      data: {
        deadlineAt: newDeadlineAt,
        extendedDeadlineAt: extensionApplied ? newDeadlineAt : null,
        isDeadlineExtended: extensionApplied
          ? true
          : document.isDeadlineExtended,
        submittedAt: null,
      },
    });

    if (extensionApplied) {
      await this.audit.log({
        userId,
        action: AuditAction.FINANCIAL_DEADLINE_EXTENDED,
        documentId,
        meta: {
          title: document.title,
          extendedByDays: 5,
          newDeadlineAt: newDeadlineAt.toISOString(),
        },
      });
    }

    return {
      extensionApplied,
      deadlineAt: newDeadlineAt,
    };
  }

  getDeadlineSnapshot(
    document: FinancialDeadlineDocument,
  ): FinancialDeadlineSnapshot {
    if (document.status === DocumentStatus.CLOSED) {
      return {
        state: 'EXPIRED',
        deadlineAt: document.deadlineAt,
        extendedDeadlineAt: document.extendedDeadlineAt,
        isDeadlineExtended: document.isDeadlineExtended,
        isExpired: true,
        isPaused: false,
        daysLeft: 0,
        remainingMs: 0,
      };
    }

    if (document.status === DocumentStatus.APPROVED) {
      return {
        state: 'COMPLETED',
        deadlineAt: document.deadlineAt,
        extendedDeadlineAt: document.extendedDeadlineAt,
        isDeadlineExtended: document.isDeadlineExtended,
        isExpired: false,
        isPaused: false,
        daysLeft: 0,
        remainingMs: 0,
      };
    }

    if (
      document.status === DocumentStatus.IN_PROGRESS &&
      document.deadlineAt &&
      document.submittedAt
    ) {
      const remainingMs = Math.max(
        0,
        document.deadlineAt.getTime() - document.submittedAt.getTime(),
      );

      return {
        state: 'PAUSED',
        deadlineAt: document.deadlineAt,
        extendedDeadlineAt: document.extendedDeadlineAt,
        isDeadlineExtended: document.isDeadlineExtended,
        isExpired: false,
        isPaused: true,
        daysLeft: Math.ceil(remainingMs / (24 * 60 * 60 * 1000)),
        remainingMs,
      };
    }

    if (!document.deadlineAt) {
      return this.buildRunningSnapshot(
        null,
        document.extendedDeadlineAt,
        document.isDeadlineExtended,
      );
    }

    return this.buildRunningSnapshot(
      document.deadlineAt,
      document.extendedDeadlineAt,
      document.isDeadlineExtended,
    );
  }

  private async sendPendingReminderEmails() {
    const now = new Date();
    const reminderThreshold = new Date(now.getTime() + FIVE_DAYS_MS);
    const documents = await this.prisma.document.findMany({
      where: {
        type: DocumentType.FINANCIAL,
        status: { in: [DocumentStatus.DRAFT, DocumentStatus.REJECTED] },
        deadlineAt: {
          gt: now,
          lte: reminderThreshold,
        },
      },
      select: {
        id: true,
        title: true,
        deadlineAt: true,
        club: {
          select: {
            isActive: true,
            name: true,
          },
        },
        createdBy: {
          select: {
            id: true,
            email: true,
            name: true,
          },
        },
        audits: {
          where: { action: AuditAction.FINANCIAL_REMINDER_SENT },
          select: { id: true },
          take: 1,
        },
      },
    });

    for (const document of documents) {
      if (!document.club.isActive || document.audits.length > 0) {
        continue;
      }

      if (!document.createdBy.email || !document.deadlineAt) {
        continue;
      }

      const sent = await this.email.sendFinancialDeadlineReminderEmail({
        to: document.createdBy.email,
        studentName: document.createdBy.name || 'Student',
        documentTitle: document.title,
        daysLeft: Math.ceil(
          (document.deadlineAt.getTime() - now.getTime()) /
            (24 * 60 * 60 * 1000),
        ),
        documentId: document.id,
      });

      if (!sent) {
        continue;
      }

      await this.audit.log({
        userId: document.createdBy.id,
        action: AuditAction.FINANCIAL_REMINDER_SENT,
        documentId: document.id,
        meta: {
          title: document.title,
          reminderType: 'FIVE_DAYS_LEFT',
          deadlineAt: document.deadlineAt.toISOString(),
        },
      });
    }

    const proposals = await this.prisma.document.findMany({
      where: {
        type: DocumentType.PROPOSAL,
        status: DocumentStatus.APPROVED,
        eventDate: {
          not: null,
          lt: now,
          gt: new Date(now.getTime() - THIRTY_DAYS_MS),
        },
        club: {
          isActive: true,
        },
        financialDocs: {
          none: {},
        },
      },
      select: {
        id: true,
        title: true,
        eventDate: true,
        club: {
          select: {
            isActive: true,
          },
        },
        createdBy: {
          select: {
            id: true,
            email: true,
            name: true,
          },
        },
        audits: {
          where: { action: AuditAction.FINANCIAL_REMINDER_SENT },
          select: { id: true },
          take: 1,
        },
      },
    });

    for (const proposal of proposals) {
      if (
        !proposal.club.isActive ||
        proposal.audits.length > 0 ||
        !proposal.eventDate ||
        !proposal.createdBy.email
      ) {
        continue;
      }

      const deadlineAt = this.getInitialDeadlineFromEventDate(
        proposal.eventDate,
      );
      if (!deadlineAt || deadlineAt <= now || deadlineAt > reminderThreshold) {
        continue;
      }

      const sent = await this.email.sendFinancialDeadlineReminderEmail({
        to: proposal.createdBy.email,
        studentName: proposal.createdBy.name || 'Student',
        documentTitle: `${proposal.title} Financial Approval`,
        daysLeft: Math.ceil(
          (deadlineAt.getTime() - now.getTime()) / (24 * 60 * 60 * 1000),
        ),
        actionPath: '/dashboard/student/financial',
      });

      if (!sent) {
        continue;
      }

      await this.audit.log({
        userId: proposal.createdBy.id,
        action: AuditAction.FINANCIAL_REMINDER_SENT,
        documentId: proposal.id,
        meta: {
          title: proposal.title,
          reminderType: 'FIVE_DAYS_LEFT_FROM_EVENT',
          deadlineAt: deadlineAt.toISOString(),
        },
      });
    }
  }

  private async autoDeactivateExpiredClubs() {
    const now = new Date();
    const expiredDocuments = await this.prisma.document.findMany({
      where: {
        type: DocumentType.FINANCIAL,
        status: { in: [DocumentStatus.DRAFT, DocumentStatus.REJECTED] },
        deadlineAt: { lte: now },
      },
      select: {
        id: true,
        title: true,
        clubId: true,
        createdById: true,
        club: {
          select: {
            name: true,
            email: true,
            isActive: true,
          },
        },
      },
    });

    for (const document of expiredDocuments) {
      const { clubDeactivated } = await this.prisma.$transaction(async (tx) => {
        await tx.document.update({
          where: { id: document.id },
          data: {
            status: DocumentStatus.CLOSED,
            updatedAt: now,
          },
        });

        const result = await tx.club.updateMany({
          where: {
            id: document.clubId,
            isActive: true,
          },
          data: {
            isActive: false,
          },
        });

        return {
          clubDeactivated: result.count > 0,
        };
      });

      await this.audit.log({
        userId: document.createdById,
        action: AuditAction.FINANCIAL_CLOSED,
        documentId: document.id,
        meta: {
          clubId: document.clubId,
          clubName: document.club.name,
          reason: 'Financial approval deadline expired',
          title: document.title,
        },
      });

      if (!clubDeactivated) {
        continue;
      }

      await this.audit.log({
        userId: document.createdById,
        action: AuditAction.CLUB_AUTO_DEACTIVATED,
        documentId: document.id,
        meta: {
          clubId: document.clubId,
          clubName: document.club.name,
          clubEmail: document.club.email,
          reason: 'Financial approval deadline expired',
          title: document.title,
        },
      });

      if (document.club.email) {
        await this.email.sendClubFinancialDeactivationEmail({
          to: document.club.email,
          clubName: document.club.name,
          documentTitle: document.title,
        });
      }
    }

    const expiredProposals = await this.prisma.document.findMany({
      where: {
        type: DocumentType.PROPOSAL,
        status: DocumentStatus.APPROVED,
        eventDate: {
          not: null,
          lte: new Date(Date.now() - THIRTY_DAYS_MS),
        },
        club: {
          isActive: true,
        },
        financialDocs: {
          none: {},
        },
      },
      select: {
        id: true,
        title: true,
        clubId: true,
        createdById: true,
        club: {
          select: {
            name: true,
            email: true,
          },
        },
      },
    });

    for (const proposal of expiredProposals) {
      const result = await this.prisma.club.updateMany({
        where: {
          id: proposal.clubId,
          isActive: true,
        },
        data: {
          isActive: false,
        },
      });

      if (result.count === 0) {
        continue;
      }

      await this.audit.log({
        userId: proposal.createdById,
        action: AuditAction.CLUB_AUTO_DEACTIVATED,
        documentId: proposal.id,
        meta: {
          clubId: proposal.clubId,
          clubName: proposal.club.name,
          clubEmail: proposal.club.email,
          reason:
            'Financial approval was not created or submitted within 30 days after the event date',
          title: proposal.title,
        },
      });
    }
  }
}
