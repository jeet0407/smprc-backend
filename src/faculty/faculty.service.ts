import {
  Injectable,
  NotFoundException,
  ForbiddenException,
  BadRequestException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { S3Service } from '../s3/s3.service';
import { AuditService } from '../audit/audit.service';
import { AuditAction, StepStatus, UserRole } from '@prisma/client';
import { Readable } from 'stream';
import { isValidImageBuffer, isSafeFilename } from '../common/sanitize';
import { UpdateFacultyLeaveDto } from './dto/update-faculty-leave.dto';
import { getActiveDocumentQueries } from '../student/services/document-query-metadata';

@Injectable()
export class FacultyService {
  constructor(
    private prisma: PrismaService,
    private s3: S3Service,
    private audit: AuditService,
  ) {}

  async getProfile(facultyId: string) {
    const faculty = await this.prisma.user.findUnique({
      where: { id: facultyId },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        signatureUrl: true,
        createdAt: true,
      },
    });

    if (!faculty || faculty.role !== UserRole.FACULTY) {
      throw new NotFoundException('Faculty not found');
    }

    return faculty;
  }

  async getLeaveStatus(facultyId: string) {
    const faculty = await this.ensureFacultyExists(facultyId);

    return {
      isOnLeave: faculty.isOnLeave,
    };
  }

  async updateLeaveStatus(facultyId: string, dto: UpdateFacultyLeaveDto) {
    const faculty = await this.ensureFacultyExists(facultyId);

    if (dto.isOnLeave) {
      const pendingSteps = await this.prisma.documentFlowStep.findMany({
        where: {
          assignedRole: UserRole.FACULTY,
          assignedUserId: facultyId,
          status: StepStatus.PENDING,
          document: {
            status: 'IN_PROGRESS',
          },
        },
        select: {
          stepOrder: true,
          document: {
            select: {
              currentStep: true,
            },
          },
        },
      });

      const hasCurrentPendingDocuments = pendingSteps.some(
        (step) => step.stepOrder === step.document.currentStep,
      );

      if (hasCurrentPendingDocuments) {
        throw new BadRequestException(
          'Please approve or reject your pending documents before going on leave.',
        );
      }
    }

    const leave = await this.prisma.user.update({
      where: { id: facultyId },
      data: {
        isOnLeave: dto.isOnLeave,
      },
      select: {
        id: true,
        isOnLeave: true,
      },
    });

    void this.audit
      .log({
        userId: facultyId,
        action: dto.isOnLeave
          ? AuditAction.FACULTY_LEAVE_SET
          : AuditAction.FACULTY_LEAVE_CLEARED,
        meta: {
          facultyId: faculty.id,
          facultyName: faculty.name,
          facultyEmail: faculty.email,
          leaveStatus: leave.isOnLeave ? 'ON_LEAVE' : 'AVAILABLE',
        },
      })
      .catch((error: unknown) => {
        console.error('Faculty leave audit failed:', error);
      });

    return {
      message: leave.isOnLeave
        ? 'Leave status updated successfully'
        : 'Leave cleared successfully',
      isOnLeave: leave.isOnLeave,
    };
  }

  async getPendingDocuments(facultyId: string) {
    const steps = await this.prisma.documentFlowStep.findMany({
      where: {
        assignedRole: UserRole.FACULTY,
        assignedUserId: facultyId,
        status: StepStatus.PENDING,
        document: {
          status: 'IN_PROGRESS',
        },
      },
      include: {
        document: {
          select: {
            id: true,
            title: true,
            status: true,
            currentStep: true,
            pdfUrl: true,
            metadata: true,
            createdAt: true,
            club: {
              select: {
                id: true,
                name: true,
              },
            },
            createdBy: {
              select: {
                id: true,
                name: true,
              },
            },
          },
        },
      },
      orderBy: {
        document: {
          createdAt: 'desc',
        },
      },
    });

    const filtered = steps.filter(
      (step) => step.stepOrder === step.document.currentStep,
    );

    return filtered.map((step) => ({
      stepId: step.id,
      stepOrder: step.stepOrder,
      document: {
        ...step.document,
        activeQueries: getActiveDocumentQueries(step.document.metadata),
      },
    }));
  }

  async getDocumentHistory(facultyId: string) {
    const history = await this.prisma.documentFlowStep.findMany({
      where: {
        assignedRole: UserRole.FACULTY,
        assignedUserId: facultyId,
        status: {
          in: [
            StepStatus.APPROVED,
            StepStatus.REJECTED,
            StepStatus.SKIPPED_ON_LEAVE,
          ],
        },
      },
      include: {
        document: {
          select: {
            id: true,
            title: true,
            status: true,
            pdfUrl: true,
            createdAt: true,
            club: {
              select: {
                id: true,
                name: true,
              },
            },
          },
        },
      },
      orderBy: {
        actedAt: 'desc',
      },
    });

    return history.map((step) => ({
      stepId: step.id,
      stepOrder: step.stepOrder,
      status: step.status,
      feedback: step.feedback,
      actedAt: step.actedAt,
      document: step.document,
    }));
  }

  async getInProgressDocuments(facultyId: string) {
    const steps = await this.prisma.documentFlowStep.findMany({
      where: {
        assignedRole: UserRole.FACULTY,
        assignedUserId: facultyId,
        status: StepStatus.APPROVED,
        document: {
          status: 'IN_PROGRESS',
        },
      },
      include: {
        document: {
          select: {
            id: true,
            title: true,
            status: true,
            currentStep: true,
            pdfUrl: true,
            metadata: true,
            createdAt: true,
            club: {
              select: {
                id: true,
                name: true,
              },
            },
          },
        },
      },
      orderBy: {
        actedAt: 'desc',
      },
    });

    return steps.map((step) => ({
      stepId: step.id,
      stepOrder: step.stepOrder,
      status: step.status,
      feedback: step.feedback,
      actedAt: step.actedAt,
      document: {
        ...step.document,
        activeQueries: getActiveDocumentQueries(step.document.metadata),
      },
    }));
  }

  async getDashboardStats(facultyId: string) {
    const pendingSteps = await this.prisma.documentFlowStep.findMany({
      where: {
        assignedRole: UserRole.FACULTY,
        assignedUserId: facultyId,
        status: StepStatus.PENDING,
        document: { status: 'IN_PROGRESS' },
      },
      select: {
        stepOrder: true,
        document: { select: { currentStep: true } },
      },
    });

    const pending = pendingSteps.filter(
      (step) => step.stepOrder === step.document.currentStep,
    ).length;

    const [approved, rejected] = await Promise.all([
      this.prisma.documentFlowStep.count({
        where: {
          assignedRole: UserRole.FACULTY,
          assignedUserId: facultyId,
          status: StepStatus.APPROVED,
        },
      }),
      this.prisma.documentFlowStep.count({
        where: {
          assignedRole: UserRole.FACULTY,
          assignedUserId: facultyId,
          status: StepStatus.REJECTED,
        },
      }),
    ]);

    return {
      pending,
      approved,
      rejected,
      total: approved + rejected,
    };
  }

  async uploadSignature(facultyId: string, file: Express.Multer.File) {
    if (!isValidImageBuffer(file.buffer, file.mimetype)) {
      throw new BadRequestException(
        'Invalid image file. The file content does not match a valid image format.',
      );
    }

    if (!isSafeFilename(file.originalname)) {
      throw new BadRequestException('Filename contains invalid characters.');
    }

    const s3Key = await this.s3.uploadSignature(file);

    const oldUser = await this.prisma.user.findUnique({
      where: { id: facultyId },
      select: { signatureUrl: true },
    });

    if (oldUser?.signatureUrl) {
      await this.s3.deleteFile(oldUser.signatureUrl).catch(() => {
        return undefined;
      });
    }

    const hadSignature = !!oldUser?.signatureUrl;

    const updated = await this.prisma.user.update({
      where: { id: facultyId },
      data: { signatureUrl: s3Key },
      select: {
        id: true,
        name: true,
        signatureUrl: true,
      },
    });

    this.audit
      .log({
        userId: facultyId,
        action: hadSignature
          ? AuditAction.SIGNATURE_UPDATED
          : AuditAction.SIGNATURE_UPLOADED,
        meta: {
          facultyName: updated.name,
        },
      })
      .catch((err) => console.error('Audit log failed:', err));

    return {
      message: 'Signature uploaded successfully',
      signatureKey: updated.signatureUrl,
    };
  }

  async getSignature(facultyId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: facultyId },
      select: { signatureUrl: true },
    });

    if (!user || !user.signatureUrl) {
      throw new NotFoundException('Signature not found');
    }

    const signedUrl = await this.s3.getSignedUrl(user.signatureUrl);

    return {
      signatureUrl: signedUrl,
      hasSignature: true,
    };
  }

  async getDocumentDetails(facultyId: string, documentId: string) {
    const document = await this.prisma.document.findUnique({
      where: { id: documentId },
      include: {
        club: {
          select: {
            id: true,
            name: true,
          },
        },
        createdBy: {
          select: {
            id: true,
            name: true,
          },
        },
        steps: {
          include: {
            assignedUser: {
              select: {
                id: true,
                name: true,
                role: true,
              },
            },
          },
          orderBy: {
            stepOrder: 'asc',
          },
        },
      },
    });

    if (!document) {
      throw new NotFoundException('Document not found');
    }

    const isAssigned = document.steps.some(
      (s) =>
        s.assignedUserId === facultyId || s.assignedRole === UserRole.FACULTY,
    );

    if (!isAssigned) {
      throw new ForbiddenException('You do not have access to this document');
    }

    const myStep = document.steps.find((s) => s.assignedUserId === facultyId);

    let pdfUrl: string | null = null;
    if (document.pdfUrl) {
      try {
        pdfUrl = await this.s3.getSignedUrl(document.pdfUrl);
      } catch (error) {
        console.error('Error generating signed URL:', error);
        pdfUrl = document.pdfUrl;
      }
    }

    return {
      ...document,
      activeQueries: getActiveDocumentQueries(document.metadata),
      pdfUrl,
      myStep: myStep
        ? {
            stepId: myStep.id,
            stepOrder: myStep.stepOrder,
            status: myStep.status,
            isCurrentStep: myStep.stepOrder === document.currentStep,
            canAct:
              myStep.status === StepStatus.PENDING &&
              myStep.stepOrder === document.currentStep &&
              document.status === 'IN_PROGRESS',
          }
        : null,
    };
  }

  async streamDocumentPdf(
    facultyId: string,
    documentId: string,
  ): Promise<Readable> {
    const document = await this.prisma.document.findUnique({
      where: { id: documentId },
      select: {
        pdfUrl: true,
        steps: {
          select: {
            assignedUserId: true,
            assignedRole: true,
          },
        },
      },
    });

    if (!document) {
      throw new NotFoundException('Document not found');
    }

    const isAssigned = document.steps.some(
      (s) =>
        s.assignedUserId === facultyId || s.assignedRole === UserRole.FACULTY,
    );

    if (!isAssigned) {
      throw new ForbiddenException('You do not have access to this document');
    }

    if (!document.pdfUrl) {
      throw new NotFoundException('PDF not available for this document');
    }

    return this.s3.getFileStream(document.pdfUrl);
  }

  private async ensureFacultyExists(facultyId: string): Promise<{
    id: string;
    name: string;
    email: string;
    role: UserRole;
    isOnLeave: boolean;
  }> {
    const faculty = await this.prisma.user.findUnique({
      where: { id: facultyId },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        isOnLeave: true,
      },
    });

    if (!faculty || faculty.role !== UserRole.FACULTY) {
      throw new NotFoundException('Faculty not found');
    }

    return faculty;
  }
}
