import { Injectable, NotFoundException } from '@nestjs/common';
import {
  AuditAction,
  DocumentStatus,
  StepStatus,
  UserRole,
} from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { S3Service } from '../../s3/s3.service';
import { AuditService } from '../../audit/audit.service';
import { EmailService } from '../../email/email.service';
import {
  SignatureCoordinates,
  SignatureEmbeddingService,
} from './signature-embedding.service';

@Injectable()
export class FacultyLeaveWorkflowService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly s3: S3Service,
    private readonly audit: AuditService,
    private readonly email: EmailService,
    private readonly signatureEmbedding: SignatureEmbeddingService,
  ) {}

  async isFacultyOnLeave(facultyId: string): Promise<boolean> {
    const faculty = await this.prisma.user.findUnique({
      where: { id: facultyId },
      select: { isOnLeave: true },
    });

    return !!faculty?.isOnLeave;
  }

  async skipPendingDocumentsForFaculty(facultyId: string): Promise<number> {
    const pendingSteps = await this.prisma.documentFlowStep.findMany({
      where: {
        assignedRole: UserRole.FACULTY,
        assignedUserId: facultyId,
        status: StepStatus.PENDING,
        document: {
          status: DocumentStatus.IN_PROGRESS,
        },
      },
      select: {
        documentId: true,
        stepOrder: true,
        document: {
          select: {
            currentStep: true,
          },
        },
      },
    });

    const currentDocumentIds = [
      ...new Set(
        pendingSteps
          .filter((step) => step.stepOrder === step.document.currentStep)
          .map((step) => step.documentId),
      ),
    ];

    let skippedSteps = 0;
    for (const documentId of currentDocumentIds) {
      const result = await this.processCurrentStepIfFacultyOnLeave(documentId);
      if (result.status === DocumentStatus.IN_PROGRESS) {
        await this.notifyCurrentStepAuthority(documentId);
      }
      skippedSteps += result.skippedSteps;
    }

    return skippedSteps;
  }

  async processCurrentStepIfFacultyOnLeave(documentId: string): Promise<{
    documentId: string;
    status: DocumentStatus;
    currentStep: number;
    title: string;
    currentStepAssignedRole: UserRole | null;
    currentStepAssignedUserId: string | null;
    skippedSteps: number;
  }> {
    let skippedSteps = 0;

    while (true) {
      const document = await this.prisma.document.findUnique({
        where: { id: documentId },
        select: {
          id: true,
          title: true,
          status: true,
          currentStep: true,
          pdfUrl: true,
          club: {
            select: {
              name: true,
            },
          },
          createdBy: {
            select: {
              name: true,
            },
          },
          steps: {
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

      const currentStep = document.steps.find(
        (step) => step.stepOrder === document.currentStep,
      );

      if (
        document.status !== DocumentStatus.IN_PROGRESS ||
        !currentStep ||
        currentStep.assignedRole !== UserRole.FACULTY ||
        currentStep.status !== StepStatus.PENDING ||
        !currentStep.assignedUserId
      ) {
        return {
          documentId: document.id,
          status: document.status,
          currentStep: document.currentStep,
          title: document.title,
          currentStepAssignedRole: currentStep?.assignedRole ?? null,
          currentStepAssignedUserId: currentStep?.assignedUserId ?? null,
          skippedSteps,
        };
      }

      const onLeave = await this.isFacultyOnLeave(currentStep.assignedUserId);
      if (!onLeave) {
        return {
          documentId: document.id,
          status: document.status,
          currentStep: document.currentStep,
          title: document.title,
          currentStepAssignedRole: currentStep.assignedRole,
          currentStepAssignedUserId: currentStep.assignedUserId,
          skippedSteps,
        };
      }

      const newPdfKey = document.pdfUrl
        ? await this.applyOnLeaveStamp(
            document.id,
            document.pdfUrl,
            currentStep.stepOrder,
          )
        : null;

      const totalSteps = document.steps.length;
      const isLastStep = currentStep.stepOrder === totalSteps;
      const nextStep = isLastStep ? totalSteps : document.currentStep + 1;
      const newStatus = isLastStep
        ? DocumentStatus.APPROVED
        : DocumentStatus.IN_PROGRESS;

      await this.prisma.$transaction(async (tx) => {
        await tx.documentFlowStep.update({
          where: { id: currentStep.id },
          data: {
            status: StepStatus.SKIPPED_ON_LEAVE,
            feedback: 'Faculty on Leave',
            actedAt: new Date(),
          },
        });

        await tx.document.update({
          where: { id: document.id },
          data: {
            status: newStatus,
            currentStep: nextStep,
            pdfUrl: newPdfKey ?? document.pdfUrl,
            updatedAt: new Date(),
          },
        });
      });

      if (document.pdfUrl && newPdfKey && newPdfKey !== document.pdfUrl) {
        await this.s3.deleteFile(document.pdfUrl).catch(() => undefined);
      }

      await this.audit.log({
        userId: currentStep.assignedUserId,
        action: AuditAction.SKIPPED_ON_LEAVE,
        documentId: document.id,
        meta: {
          documentTitle: document.title,
          documentStatusAfterSkip: newStatus,
          stepOrder: currentStep.stepOrder,
          reason: 'Faculty on Leave',
          assignedRole: currentStep.assignedRole,
          facultyId: currentStep.assignedUserId,
          skippedAt: new Date().toISOString(),
          clubName: document.club.name,
          submittedBy: document.createdBy.name,
          nextStep,
          wasFinalStep: isLastStep,
        },
      });

      skippedSteps += 1;
    }
  }

  async notifyCurrentStepAuthority(documentId: string): Promise<void> {
    const document = await this.prisma.document.findUnique({
      where: { id: documentId },
      select: {
        id: true,
        title: true,
        status: true,
        currentStep: true,
        club: {
          select: {
            name: true,
          },
        },
        createdBy: {
          select: {
            name: true,
          },
        },
        steps: {
          orderBy: { stepOrder: 'asc' },
          select: {
            stepOrder: true,
            assignedRole: true,
            assignedUserId: true,
            status: true,
          },
        },
      },
    });

    if (!document || document.status !== DocumentStatus.IN_PROGRESS) {
      return;
    }

    const currentStep = document.steps.find(
      (step) => step.stepOrder === document.currentStep,
    );

    if (!currentStep || currentStep.status !== StepStatus.PENDING) {
      return;
    }

    await this.notifyCurrentAuthority(
      currentStep.assignedRole,
      currentStep.assignedUserId,
      document.title,
      document.club.name,
      document.createdBy.name,
      document.id,
    );
  }

  private async applyOnLeaveStamp(
    documentId: string,
    pdfKey: string,
    stepOrder: number,
  ): Promise<string> {
    const slot = await this.prisma.documentSlot.findFirst({
      where: {
        documentId,
        assignedStep: stepOrder,
      },
      select: {
        page: true,
        x: true,
        y: true,
        width: true,
        height: true,
      },
    });

    if (!slot) {
      throw new NotFoundException(
        `Signature slot for skipped leave step ${stepOrder} was not found`,
      );
    }

    const coordinates: SignatureCoordinates = {
      page: slot.page,
      x: slot.x,
      y: slot.y,
      width: slot.width,
      height: slot.height,
    };

    const pdfBuffer = await this.s3.getFileBuffer(pdfKey);
    const stampedPdf = await this.signatureEmbedding.embedTextAtCoordinates(
      pdfBuffer,
      'ON LEAVE',
      coordinates,
    );

    const file: Express.Multer.File = {
      buffer: Buffer.from(stampedPdf),
      mimetype: 'application/pdf',
      originalname: `${documentId}_step${stepOrder}_leave.pdf`,
      size: stampedPdf.length,
      fieldname: 'document',
      encoding: '7bit',
      stream: null as never,
      destination: '',
      filename: `${documentId}_step${stepOrder}_leave.pdf`,
      path: '',
    };

    return this.s3.uploadDocument(file);
  }

  private async notifyFaculty(
    facultyId: string,
    documentTitle: string,
    clubName: string,
    submittedBy: string,
    documentId: string,
  ): Promise<void> {
    const faculty = await this.prisma.user.findUnique({
      where: { id: facultyId },
      select: { email: true, name: true },
    });

    if (!faculty?.email) {
      return;
    }

    await this.email.sendNewDocumentNotification({
      to: faculty.email,
      recipientName: faculty.name || 'Faculty',
      recipientRole: UserRole.FACULTY,
      documentTitle,
      clubName,
      submittedBy,
      documentId,
    });
  }

  private async notifyCurrentAuthority(
    role: UserRole,
    assignedUserId: string | null,
    documentTitle: string,
    clubName: string,
    submittedBy: string,
    documentId: string,
  ): Promise<void> {
    if (role === UserRole.FACULTY) {
      if (!assignedUserId) {
        return;
      }

      await this.notifyFaculty(
        assignedUserId,
        documentTitle,
        clubName,
        submittedBy,
        documentId,
      );
      return;
    }

    const recipients = await this.prisma.user.findMany({
      where: {
        role,
        isActive: true,
      },
      select: {
        email: true,
        name: true,
        role: true,
      },
    });

    await Promise.all(
      recipients
        .filter((recipient) => !!recipient.email)
        .map((recipient) =>
          this.email.sendNewDocumentNotification({
            to: recipient.email!,
            recipientName: recipient.name || 'Authority',
            recipientRole: recipient.role,
            documentTitle,
            clubName,
            submittedBy,
            documentId,
          }),
        ),
    );
  }
}
