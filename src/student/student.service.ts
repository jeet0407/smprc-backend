import {
  Injectable,
  NotFoundException,
  ForbiddenException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { DocumentStatus } from '@prisma/client';

@Injectable()
export class StudentService {
  constructor(private prisma: PrismaService) {}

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

    if (!user) {
      throw new NotFoundException('User not found');
    }

    return user;
  }

  async getClubDetails(userId: string) {
    // First get the user to find their clubId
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
        totalSpent: true,
        createdAt: true,
      },
    });

    if (!club) {
      throw new NotFoundException('Club not found');
    }

    // Calculate available budget
    const availableBudget =
      Number(club.sponsorBudget) +
      Number(club.allocatedBudget) -
      Number(club.totalSpent);

    return {
      ...club,
      sponsorBudget: Number(club.sponsorBudget),
      allocatedBudget: Number(club.allocatedBudget),
      totalSpent: Number(club.totalSpent),
      availableBudget,
    };
  }

  async getDocuments(userId: string, status?: string) {
    const where: { createdById: string; status?: DocumentStatus } = {
      createdById: userId,
    };

    if (
      status &&
      Object.values(DocumentStatus).includes(status as DocumentStatus)
    ) {
      where.status = status as DocumentStatus;
    }

    const documents = await this.prisma.document.findMany({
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
            faculty: {
              select: {
                id: true,
                name: true,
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

    return documents;
  }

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
            faculty: {
              select: {
                id: true,
                name: true,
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

  async getDashboardStats(userId: string) {
    // First get the user to find their clubId
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { clubId: true },
    });

    if (!user) {
      throw new NotFoundException('User not found');
    }

    // Run queries in parallel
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

    const availableBudget = club
      ? Number(club.sponsorBudget) +
        Number(club.allocatedBudget) -
        Number(club.totalSpent)
      : 0;

    return {
      documents: stats,
      budget: {
        sponsor: Number(club?.sponsorBudget || 0),
        allocated: Number(club?.allocatedBudget || 0),
        spent: Number(club?.totalSpent || 0),
        available: availableBudget,
      },
    };
  }
}
