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

@Injectable()
export class FacultyService {
  constructor(
    private prisma: PrismaService,
    private s3: S3Service,
    private audit: AuditService,
  ) {}

  // =========================
  // Profile
  // =========================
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

  // =========================
  // Pending documents
  // =========================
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

    // only current step
    const filtered = steps.filter(
      (step) => step.stepOrder === step.document.currentStep,
    );

    return filtered.map((step) => ({
      stepId: step.id,
      stepOrder: step.stepOrder,
      document: step.document,
    }));
  }

  // =========================
  // History
  // =========================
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

  // =========================
  // Dashboard stats
  // =========================
  async getDashboardStats(facultyId: string) {
    // For pending, we must only count steps where stepOrder === document.currentStep
    // (same filter as getPendingDocuments) so each faculty sees their *actual* pending count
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

  // =========================
  // Signature upload
  // =========================
  async uploadSignature(facultyId: string, file: Express.Multer.File) {
    // Validate file is a real image (magic bytes check)
    if (!isValidImageBuffer(file.buffer, file.mimetype)) {
      throw new BadRequestException(
        'Invalid image file. The file content does not match a valid image format.',
      );
    }

    // Validate filename is safe
    if (!isSafeFilename(file.originalname)) {
      throw new BadRequestException('Filename contains invalid characters.');
    }

    // Upload to S3 and get the key
    const s3Key = await this.s3.uploadSignature(file);

    // Delete old signature if exists
    const oldUser = await this.prisma.user.findUnique({
      where: { id: facultyId },
      select: { signatureUrl: true },
    });

    if (oldUser?.signatureUrl) {
      await this.s3.deleteFile(oldUser.signatureUrl).catch(() => {
        // Ignore errors if file doesn't exist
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

    // Audit log (fire and forget)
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

  // =========================
  // Document details (for review)
  // =========================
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

    // Verify this faculty is assigned to at least one step in this document
    const isAssigned = document.steps.some(
      (s) =>
        s.assignedUserId === facultyId || s.assignedRole === UserRole.FACULTY,
    );

    if (!isAssigned) {
      throw new ForbiddenException('You do not have access to this document');
    }

    // Get the step assigned to this faculty
    const myStep = document.steps.find((s) => s.assignedUserId === facultyId);

    // Convert S3 key to signed URL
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

  // =========================
  // Stream document PDF (for review)
  // =========================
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

    // Verify this faculty is assigned to at least one step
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

    const stream = await this.s3.getFileStream(document.pdfUrl);
    return stream;
  }
}
