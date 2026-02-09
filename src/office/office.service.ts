import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { AuditAction, UserRole, StepStatus } from '@prisma/client';
import { UpdateClubBudgetDto } from '../admin/dto/update-club-budget.dto';

@Injectable()
export class OfficeService {
  constructor(
    private prisma: PrismaService,
    private audit: AuditService,
  ) {}

  async getClubsWithBudget(limit: number, offset: number) {
    const clubs = await this.prisma.club.findMany({
      orderBy: { name: 'asc' },
      take: limit,
      skip: offset,
      include: {
        loginUser: {
          select: {
            id: true,
            name: true,
            email: true,
            isActive: true,
          },
        },
        _count: {
          select: {
            documents: true,
          },
        },
      },
    });

    const total = await this.prisma.club.count();

    return {
      clubs,
      total,
      limit,
      offset,
    };
  }

  async getClubDetails(clubId: string) {
    const club = await this.prisma.club.findUnique({
      where: { id: clubId },
      include: {
        loginUser: {
          select: {
            id: true,
            name: true,
            email: true,
            isActive: true,
            createdAt: true,
          },
        },
        documents: {
          take: 10,
          orderBy: { createdAt: 'desc' },
          select: {
            id: true,
            title: true,
            status: true,
            currentStep: true,
            createdAt: true,
            updatedAt: true,
          },
        },
        _count: {
          select: {
            documents: true,
          },
        },
      },
    });

    if (!club) {
      throw new NotFoundException('Club not found');
    }

    return club;
  }

  async updateClubBudget(
    clubId: string,
    dto: UpdateClubBudgetDto,
    userId: string,
  ) {
    const club = await this.prisma.club.findUnique({
      where: { id: clubId },
    });

    if (!club) {
      throw new NotFoundException('Club not found');
    }

    const updatedClub = await this.prisma.club.update({
      where: { id: clubId },
      data: {
        sponsorBudget: dto.sponsorBudget ?? club.sponsorBudget,
        allocatedBudget: dto.allocatedBudget ?? club.allocatedBudget,
        totalSpent: dto.totalSpent ?? club.totalSpent,
      },
    });

    // Log the budget update
    await this.audit.log({
      userId,
      action: AuditAction.CLUB_UPDATED,
      meta: {
        clubId: club.id,
        clubName: club.name,
        changes: {
          sponsorBudget: {
            old: club.sponsorBudget.toString(),
            new: updatedClub.sponsorBudget.toString(),
          },
          allocatedBudget: {
            old: club.allocatedBudget.toString(),
            new: updatedClub.allocatedBudget.toString(),
          },
          totalSpent: {
            old: club.totalSpent.toString(),
            new: updatedClub.totalSpent.toString(),
          },
        },
      },
    });

    return updatedClub;
  }

  async getDashboardStats() {
    const [totalClubs, activeClubs, totalDocuments, pendingDocuments] =
      await Promise.all([
        this.prisma.club.count(),
        this.prisma.club.count({ where: { isActive: true } }),
        this.prisma.document.count(),
        this.prisma.document.count({ where: { status: 'IN_PROGRESS' } }),
      ]);

    // Calculate total budgets
    const budgetStats = await this.prisma.club.aggregate({
      _sum: {
        sponsorBudget: true,
        allocatedBudget: true,
        totalSpent: true,
      },
    });

    return {
      totalClubs,
      activeClubs,
      totalDocuments,
      pendingDocuments,
      budgets: {
        totalSponsorBudget: budgetStats._sum.sponsorBudget || 0,
        totalAllocatedBudget: budgetStats._sum.allocatedBudget || 0,
        totalSpent: budgetStats._sum.totalSpent || 0,
      },
    };
  }

  async getAudits(limit: number, offset: number) {
    return this.audit.getAll(limit, offset);
  }

  async getPendingDocuments(role: UserRole, limit: number = 20) {
    const steps = await this.prisma.documentFlowStep.findMany({
      where: {
        assignedRole: role,
        status: StepStatus.PENDING,
      },
      include: {
        document: {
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
          },
        },
      },
      orderBy: {
        document: {
          createdAt: 'desc',
        },
      },
      take: limit,
    });

    return steps;
  }
}
