import {
  Injectable,
  NotFoundException,
  ForbiddenException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { DocumentStatus, UserRole } from '@prisma/client';

@Injectable()
export class StudentService {
  constructor(private prisma: PrismaService) {}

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
      select: { clubId: true, role: true },
    });

    if (!user || user.role !== UserRole.STUDENT_HEAD || !user.clubId) {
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
        totalSpent: true,
        createdAt: true,
      },
    });

    if (!club) {
      throw new NotFoundException('Club not found');
    }

    const sponsor = Number(club.sponsorBudget);
    const allocated = Number(club.allocatedBudget);
    const spent = Number(club.totalSpent);

    return {
      ...club,
      sponsorBudget: sponsor,
      allocatedBudget: allocated,
      totalSpent: spent,
      availableBudget: sponsor + allocated - spent,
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
  // Dashboard stats
  // =========================
  async getDashboardStats(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { clubId: true, role: true },
    });

    if (!user || user.role !== UserRole.STUDENT_HEAD) {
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
              totalSpent: true,
            },
          })
        : null,
    ]);

    const docStats = {
      draft: 0,
      inProgress: 0,
      approved: 0,
      rejected: 0,
      total: 0,
    };

    for (const row of documents) {
      const count = row._count.status;
      docStats.total += count;

      switch (row.status) {
        case DocumentStatus.DRAFT:
          docStats.draft = count;
          break;
        case DocumentStatus.IN_PROGRESS:
          docStats.inProgress = count;
          break;
        case DocumentStatus.APPROVED:
          docStats.approved = count;
          break;
        case DocumentStatus.REJECTED:
          docStats.rejected = count;
          break;
      }
    }

    const sponsor = Number(club?.sponsorBudget ?? 0);
    const allocated = Number(club?.allocatedBudget ?? 0);
    const spent = Number(club?.totalSpent ?? 0);

    return {
      documents: docStats,
      budget: {
        sponsor,
        allocated,
        spent,
        available: sponsor + allocated - spent,
      },
    };
  }
}
