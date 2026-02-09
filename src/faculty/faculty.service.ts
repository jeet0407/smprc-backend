import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { StepStatus, UserRole } from '@prisma/client';

@Injectable()
export class FacultyService {
  constructor(private prisma: PrismaService) {}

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
    const [pending, approved, rejected] = await Promise.all([
      this.prisma.documentFlowStep.count({
        where: {
          assignedRole: UserRole.FACULTY,
          assignedUserId: facultyId,
          status: StepStatus.PENDING,
          document: { status: 'IN_PROGRESS' },
        },
      }),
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
    const base64 = `data:${file.mimetype};base64,${file.buffer.toString(
      'base64',
    )}`;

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
