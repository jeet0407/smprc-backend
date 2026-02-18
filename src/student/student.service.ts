import {
  Injectable,
  NotFoundException,
  ForbiddenException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { S3Service } from '../s3/s3.service';
import { DocumentStatus, UserRole } from '@prisma/client';

@Injectable()
export class StudentService {
  constructor(
    private prisma: PrismaService,
    private s3: S3Service,
  ) {}

  // =========================
  // Profile
  // =========================
  async getProfile(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        createdAt: true,
        club: {
          select: {
            id: true,
            name: true,
            email: true,
            isActive: true,
          },
        },
      },
    });

    if (!user || user.role !== UserRole.STUDENT_HEAD) {
      throw new NotFoundException('Student head not found');
    }

    return user;
  }

  // =========================
  // Club details + budget
  // =========================
  async getClubDetails(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { clubId: true },
    });

    if (!user || !user.clubId) {
      throw new NotFoundException('Club not found for this user');
    }

    const club = await this.prisma.club.findUnique({
      where: { id: user.clubId },
      select: {
        id: true,
        name: true,
        email: true,
        isActive: true,
        sponsorBudget: true,
        allocatedBudget: true,
        allocatedSpent: true,
        createdAt: true,
      },
    });

    if (!club) {
      throw new NotFoundException('Club not found');
    }

    // Calculate available budgets
    const allocatedRemaining =
      Number(club.allocatedBudget) - Number(club.allocatedSpent);
    const totalAvailable = Number(club.sponsorBudget) + allocatedRemaining;

    return {
      ...club,
      sponsorBudget: Number(club.sponsorBudget),
      allocatedBudget: Number(club.allocatedBudget),
      allocatedSpent: Number(club.allocatedSpent),
      allocatedRemaining,
      totalAvailable,
    };
  }

  // =========================
  // Dashboard stats
  // =========================
  async getDashboardStats(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { clubId: true },
    });

    if (!user) {
      throw new NotFoundException('User not found');
    }

    const [documents, club] = await Promise.all([
      this.prisma.document.groupBy({
        by: ['status'],
        where: { createdById: userId },
        _count: { status: true },
      }),
      user.clubId
        ? this.prisma.club.findUnique({
            where: { id: user.clubId },
            select: {
              sponsorBudget: true,
              allocatedBudget: true,
              allocatedSpent: true,
            },
          })
        : null,
    ]);

    const stats = {
      draft: 0,
      inProgress: 0,
      approved: 0,
      rejected: 0,
      total: 0,
    };

    documents.forEach((doc) => {
      const count = doc._count.status;
      stats.total += count;

      switch (doc.status) {
        case 'DRAFT':
          stats.draft = count;
          break;
        case 'IN_PROGRESS':
          stats.inProgress = count;
          break;
        case 'APPROVED':
          stats.approved = count;
          break;
        case 'REJECTED':
          stats.rejected = count;
          break;
      }
    });

    const sponsorBudget = Number(club?.sponsorBudget || 0);
    const allocatedBudget = Number(club?.allocatedBudget || 0);
    const allocatedSpent = Number(club?.allocatedSpent || 0);
    const allocatedRemaining = allocatedBudget - allocatedSpent;
    const totalAvailable = sponsorBudget + allocatedRemaining;

    return {
      documents: stats,
      budget: {
        sponsor: sponsorBudget,
        allocated: allocatedBudget,
        allocatedSpent,
        allocatedRemaining,
        totalAvailable,
      },
    };
  }

  // =========================
  // Documents list
  // =========================
  async getDocuments(userId: string, status?: DocumentStatus) {
    const where: {
      createdById: string;
      status?: DocumentStatus;
    } = {
      createdById: userId,
    };

    if (status && Object.values(DocumentStatus).includes(status)) {
      where.status = status;
    }

    return this.prisma.document.findMany({
      where,
      select: {
        id: true,
        title: true,
        status: true,
        currentStep: true,
        pdfUrl: true,
        createdAt: true,
        updatedAt: true,
        steps: {
          select: {
            id: true,
            stepOrder: true,
            status: true,
            feedback: true,
            actedAt: true,
            assignedRole: true,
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
      orderBy: {
        createdAt: 'desc',
      },
    });
  }

  // =========================
  // Single document details
  // =========================
  async getDocumentDetails(userId: string, documentId: string) {
    const document = await this.prisma.document.findUnique({
      where: { id: documentId },
      include: {
        club: {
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
        slots: true,
      },
    });

    if (!document) {
      throw new NotFoundException('Document not found');
    }

    if (document.createdById !== userId) {
      throw new ForbiddenException('You do not have access to this document');
    }

    return document;
  }

  // =========================
  // Signature upload
  // =========================
  async uploadSignature(userId: string, file: Express.Multer.File) {
    // Upload to S3 and get the key
    const s3Key = await this.s3.uploadSignature(file);

    // Delete old signature if exists
    const oldUser = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { signatureUrl: true },
    });

    if (oldUser?.signatureUrl) {
      await this.s3.deleteFile(oldUser.signatureUrl).catch(() => {
        // Ignore errors if file doesn't exist
      });
    }

    const updated = await this.prisma.user.update({
      where: { id: userId },
      data: { signatureUrl: s3Key },
      select: {
        id: true,
        signatureUrl: true,
      },
    });

    return {
      message: 'Signature uploaded successfully',
      signatureKey: updated.signatureUrl,
    };
  }

  async getSignature(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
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
}
