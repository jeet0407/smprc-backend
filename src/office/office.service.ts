import {
  Injectable,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { S3Service } from '../s3/s3.service';
import { AuditAction, UserRole, StepStatus } from '@prisma/client';
import { UpdateClubBudgetDto } from '../admin/dto/update-club-budget.dto';

type AuditChange = {
  field: string;
  label: string;
  old: number;
  new: number;
};

@Injectable()
export class OfficeService {
  constructor(
    private prisma: PrismaService,
    private audit: AuditService,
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
        signatureUrl: true,
        createdAt: true,
      },
    });

    if (!user) {
      throw new NotFoundException('Office user not found');
    }

    const officeRoles: UserRole[] = [
      UserRole.OFFICE_CLERK,
      UserRole.CHAIRMAN_F_SW,
      UserRole.ASSOCIATE_DEAN_SW,
      UserRole.DEAN_SW,
    ];

    if (!officeRoles.includes(user.role)) {
      throw new NotFoundException('Office user not found');
    }

    return user;
  }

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
    // Validate non-negative
    if (dto.allocatedBudget < 0) {
      throw new BadRequestException('Allocated budget cannot be negative');
    }

    const club = await this.prisma.club.findUnique({
      where: { id: clubId },
    });

    if (!club) {
      throw new NotFoundException('Club not found');
    }

    const oldAllocatedBudget = Number(club.allocatedBudget);
    const newAllocatedBudget = dto.allocatedBudget;

    // Check if this is a new allocation (different from current)
    const isNewAllocation = oldAllocatedBudget !== newAllocatedBudget;

    // Update club budget - always reset allocatedSpent when budget changes
    const updatedClub = await this.prisma.club.update({
      where: { id: clubId },
      data: {
        allocatedBudget: newAllocatedBudget,
        allocatedSpent: 0, // Always reset to 0 on new allocation
        // sponsorBudget remains unchanged
      },
    });

    const changes: AuditChange[] = [
      {
        field: 'allocatedBudget',
        label: 'Allocated Budget',
        old: oldAllocatedBudget,
        new: newAllocatedBudget,
      },
    ];

    if (isNewAllocation) {
      changes.push({
        field: 'allocatedSpent',
        label: 'Allocated Spent',
        old: Number(club.allocatedSpent),
        new: 0,
      });
    }

    await this.audit.log({
      userId,
      action: AuditAction.CLUB_UPDATED,
      meta: {
        entity: 'CLUB',
        entityId: club.id,
        entityName: club.name,
        updateType: 'BUDGET_ALLOCATION',
        isNewAcademicYear: isNewAllocation,
        changes,
      },
    });

    return {
      ...updatedClub,
      message: isNewAllocation
        ? 'New academic year budget allocated. Allocated spent has been reset to Rs 0.'
        : 'Budget updated successfully.',
    };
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
        allocatedSpent: true,
      },
    });

    return {
      totalClubs,
      activeClubs,
      totalDocuments,
      pendingDocuments,
      budgets: {
        totalSponsorBudget: Number(budgetStats._sum.sponsorBudget ?? 0),
        totalAllocatedBudget: Number(budgetStats._sum.allocatedBudget ?? 0),
        totalAllocatedSpent: Number(budgetStats._sum.allocatedSpent ?? 0),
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
