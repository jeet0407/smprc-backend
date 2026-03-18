import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { S3Service } from '../s3/s3.service';
import { AuditAction, UserRole, StepStatus } from '@prisma/client';
import { UpdateClubBudgetDto } from '../admin/dto/update-club-budget.dto';
import { isValidImageBuffer, isSafeFilename } from '../common/sanitize';
import { Readable } from 'stream';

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
        lockedSponsor: true,
        lockedAllocated: true,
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
        totalLockedSponsor: Number(budgetStats._sum.lockedSponsor ?? 0),
        totalLockedAllocated: Number(budgetStats._sum.lockedAllocated ?? 0),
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
        document: {
          status: 'IN_PROGRESS',
        },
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

    // Only include steps that are the document's current step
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
  // Document history (approved/rejected)
  // =========================
  async getDocumentHistory(userId: string, role: UserRole) {
    const officeRoles: UserRole[] = [
      UserRole.OFFICE_CLERK,
      UserRole.CHAIRMAN_F_SW,
      UserRole.ASSOCIATE_DEAN_SW,
      UserRole.DEAN_SW,
    ];

    if (!officeRoles.includes(role)) {
      throw new ForbiddenException('Not an office role');
    }

    const history = await this.prisma.documentFlowStep.findMany({
      where: {
        assignedRole: role,
        assignedUserId: userId,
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
  // Document details (for review)
  // =========================
  async getDocumentDetails(
    userId: string,
    userRole: UserRole,
    documentId: string,
  ) {
    const officeRoles: UserRole[] = [
      UserRole.OFFICE_CLERK,
      UserRole.CHAIRMAN_F_SW,
      UserRole.ASSOCIATE_DEAN_SW,
      UserRole.DEAN_SW,
    ];

    if (!officeRoles.includes(userRole)) {
      throw new ForbiddenException('Not an office role');
    }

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

    // Verify this office role has a step in this document
    const hasStep = document.steps.some((s) => s.assignedRole === userRole);

    if (!hasStep) {
      throw new ForbiddenException('You do not have access to this document');
    }

    // Get the step assigned to this office role
    const myStep = document.steps.find((s) => s.assignedRole === userRole);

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
    userId: string,
    userRole: UserRole,
    documentId: string,
  ): Promise<Readable> {
    const officeRoles: UserRole[] = [
      UserRole.OFFICE_CLERK,
      UserRole.CHAIRMAN_F_SW,
      UserRole.ASSOCIATE_DEAN_SW,
      UserRole.DEAN_SW,
    ];

    if (!officeRoles.includes(userRole)) {
      throw new ForbiddenException('Not an office role');
    }

    const document = await this.prisma.document.findUnique({
      where: { id: documentId },
      select: {
        pdfUrl: true,
        steps: {
          select: {
            assignedRole: true,
          },
        },
      },
    });

    if (!document) {
      throw new NotFoundException('Document not found');
    }

    // Verify this office role has a step in this document
    const hasStep = document.steps.some((s) => s.assignedRole === userRole);

    if (!hasStep) {
      throw new ForbiddenException('You do not have access to this document');
    }

    if (!document.pdfUrl) {
      throw new NotFoundException('PDF not available for this document');
    }

    const stream = await this.s3.getFileStream(document.pdfUrl);
    return stream;
  }

  // =========================
  // Signature upload
  // =========================
  async uploadSignature(userId: string, file: Express.Multer.File) {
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
