import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { StepStatus } from '@prisma/client';

@Injectable()
export class FacultyService {
  constructor(private prisma: PrismaService) {}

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

    if (!faculty) {
      throw new NotFoundException('Faculty not found');
    }

    return faculty;
  }

  async getPendingDocuments(facultyId: string) {
    // Get documents where this faculty is the current step and status is PENDING
    const pendingSteps = await this.prisma.documentFlowStep.findMany({
      where: {
        facultyId,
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

    // Filter to only include documents where this faculty is the current step
    const filtered = pendingSteps.filter(
      (step) => step.stepOrder === step.document.currentStep,
    );

    return filtered.map((step) => ({
      stepId: step.id,
      stepOrder: step.stepOrder,
      document: step.document,
    }));
  }

  async getDocumentHistory(facultyId: string) {
    const historySteps = await this.prisma.documentFlowStep.findMany({
      where: {
        facultyId,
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

    return historySteps.map((step) => ({
      stepId: step.id,
      stepOrder: step.stepOrder,
      status: step.status,
      feedback: step.feedback,
      actedAt: step.actedAt,
      document: step.document,
    }));
  }

  async getDashboardStats(facultyId: string) {
    const [pending, approved, rejected] = await Promise.all([
      // Pending count (documents waiting for this faculty's action)
      this.prisma.documentFlowStep.count({
        where: {
          facultyId,
          status: StepStatus.PENDING,
          document: {
            status: 'IN_PROGRESS',
          },
        },
      }),
      // Approved count
      this.prisma.documentFlowStep.count({
        where: {
          facultyId,
          status: StepStatus.APPROVED,
        },
      }),
      // Rejected count
      this.prisma.documentFlowStep.count({
        where: {
          facultyId,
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
    // For now, we'll store as base64. In production, upload to S3/Cloudinary
    // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
    const mimetype = file.mimetype as string;
    // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
    const base64 = `data:${mimetype};base64,${(file.buffer as Buffer).toString('base64')}`;

    const updated = await this.prisma.user.update({
      where: { id: facultyId },
      data: { signatureUrl: base64 },
      select: {
        id: true,
        signatureUrl: true,
      },
    });

    return {
      message: 'Signature uploaded successfully',
      signatureUrl: updated.signatureUrl,
    };
  }
}
