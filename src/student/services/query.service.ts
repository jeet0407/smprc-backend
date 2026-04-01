import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { EmailService } from '../../email/email.service';
import { SlotGeneratorService } from './slot-generator.service';
import {
  DocumentStatus,
  StepStatus,
  UserRole,
} from '@prisma/client';
import { randomUUID } from 'crypto';
import {
  appendDocumentQuery,
  closeDocumentQueryById,
  getActiveDocumentQueries,
  toDocumentMetadataJsonValue,
} from './document-query-metadata';

@Injectable()
export class QueryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly emailService: EmailService,
    private readonly slotGenerator: SlotGeneratorService,
  ) {}

  async raiseQuery(userId: string, documentId: string, message: string) {
    if (!message || message.trim().length === 0) {
      throw new BadRequestException(
        'Query message is required. Please provide your query.',
      );
    }

    const trimmedMessage = message.trim();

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

    const document = await this.prisma.document.findUnique({
      where: { id: documentId },
      select: {
        id: true,
        type: true,
        title: true,
        status: true,
        currentStep: true,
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
        `Query cannot be raised. Current status: ${document.status}`,
      );
    }

    const currentStep = document.steps.find(
      (step) => step.stepOrder === document.currentStep,
    );

    if (!currentStep) {
      throw new NotFoundException('Current workflow step not found');
    }

    this.verifyQueryPermission(user, currentStep);

    if (currentStep.status !== StepStatus.PENDING) {
      throw new BadRequestException(
        `Step has already been processed. Status: ${currentStep.status}`,
      );
    }

    const facultyCount = document.steps.filter(
      (step) => step.assignedRole === UserRole.FACULTY,
    ).length;
    const stepName = this.slotGenerator.getStepName(
      currentStep.stepOrder,
      facultyCount,
      document.type,
    );

    const query = {
      id: randomUUID(),
      message: trimmedMessage,
      stepOrder: currentStep.stepOrder,
      stepName,
      raisedByName: user.name,
      raisedByRole: user.role,
      createdAt: new Date().toISOString(),
      resolvedAt: null,
      resolvedByAction: null,
    } as const;

    await this.prisma.document.update({
      where: { id: documentId },
      data: {
        metadata: toDocumentMetadataJsonValue(
          appendDocumentQuery(document.metadata, query),
        ),
        updatedAt: new Date(),
      },
    });

    this.sendQueryEmailToClub(
      document.clubId,
      document.title,
      user.name,
      stepName,
      trimmedMessage,
      documentId,
    ).catch((error) => console.error('Query email failed:', error));

    return {
      message: 'Query raised successfully',
      query,
    };
  }

  async closeQuery(studentUserId: string, documentId: string, queryId: string) {
    const document = await this.prisma.document.findUnique({
      where: { id: documentId },
      select: {
        id: true,
        title: true,
        createdById: true,
        metadata: true,
      },
    });

    if (!document) {
      throw new NotFoundException('Document not found');
    }

    if (document.createdById !== studentUserId) {
      throw new ForbiddenException('You do not have access to this document');
    }

    const activeQuery = getActiveDocumentQueries(document.metadata).find(
      (query) => query.id === queryId,
    );

    if (!activeQuery) {
      throw new NotFoundException('Active query not found');
    }

    const actedAt = new Date();

    await this.prisma.document.update({
      where: { id: documentId },
      data: {
        metadata: toDocumentMetadataJsonValue(
          closeDocumentQueryById(document.metadata, queryId, actedAt),
        ),
        updatedAt: actedAt,
      },
    });

    return {
      message: 'Query closed successfully',
      queryId,
    };
  }

  private async sendQueryEmailToClub(
    clubId: string,
    documentTitle: string,
    raisedByName: string,
    stepName: string,
    queryMessage: string,
    documentId: string,
  ) {
    const club = await this.prisma.club.findUnique({
      where: { id: clubId },
      select: { name: true, email: true },
    });

    if (!club?.email) {
      console.error('Club email not found for query notification, clubId:', clubId);
      return;
    }

    await this.emailService.sendDocumentQueryEmail({
      to: club.email,
      clubName: club.name,
      documentTitle,
      raisedByName,
      stepName,
      queryMessage,
      documentId,
    });
  }

  private verifyQueryPermission(
    user: { id: string; role: UserRole },
    step: { assignedRole: UserRole; assignedUserId: string | null },
  ) {
    if (user.role !== step.assignedRole) {
      throw new ForbiddenException(
        `You do not have permission to raise a query on this step. Required role: ${step.assignedRole}`,
      );
    }

    if (step.assignedRole === UserRole.FACULTY && step.assignedUserId !== user.id) {
      throw new ForbiddenException(
        'You are not the assigned faculty for this step',
      );
    }
  }
}
