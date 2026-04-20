import {
  Injectable,
  NotFoundException,
  ForbiddenException,
  BadRequestException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { S3Service } from '../s3/s3.service';
import { AuditService } from '../audit/audit.service';
import {
  DocumentStatus,
  UserRole,
  AuditAction,
  Prisma,
  DocumentType,
} from '@prisma/client';
import { getActiveDocumentQueries } from './services/document-query-metadata';
import { CreateDocumentDto } from './dto/create-document.dto';
import { CreateFinancialDocumentDto } from './dto/create-financial-document.dto';
import { isValidImageBuffer, isSafeFilename } from '../common/sanitize';
import {
  generateEventPDF,
  generateFinancialApprovalPDF,
  type EventDocumentData,
  type FacultySignatureData,
  type FinancialApprovalDocumentData,
  type FinancialSupplierItem,
} from './pdf';
import { PdfAnchorLocatorService } from './services/pdf-anchor-locator.service';
import {
  SignatureEmbeddingService,
  type SignatureCoordinates,
} from './services/signature-embedding.service';
import { SlotGeneratorService } from './services/slot-generator.service';
import { FinancialDeadlineService } from './services/financial-deadline.service';
import { Readable } from 'stream';
import { PDFDocument } from 'pdf-lib';
import { PDF_ALLOWED_TYPES, PDF_MAX_SIZE } from '../s3/file.constants';
import { validateFileSize, validateFileType } from '../s3/file.validator';

@Injectable()
export class StudentService {
  private static readonly INDIAN_TIME_ZONE = 'Asia/Kolkata';

  constructor(
    private prisma: PrismaService,
    private s3: S3Service,
    private audit: AuditService,
    private anchorLocator: PdfAnchorLocatorService,
    private signatureEmbedding: SignatureEmbeddingService,
    private slotGenerator: SlotGeneratorService,
    private financialDeadline: FinancialDeadlineService,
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
      select: {
        clubId: true,
        club: {
          select: {
            isActive: true,
          },
        },
      },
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
        lockedSponsor: true,
        lockedAllocated: true,
        createdAt: true,
      },
    });

    if (!club) {
      throw new NotFoundException('Club not found');
    }

    // Calculate available budgets
    const allocatedRemaining =
      Number(club.allocatedBudget) -
      Number(club.allocatedSpent) -
      Number(club.lockedAllocated);
    const sponsorAvailable =
      Number(club.sponsorBudget) - Number(club.lockedSponsor);
    const totalAvailable = sponsorAvailable + allocatedRemaining;

    return {
      ...club,
      sponsorBudget: Number(club.sponsorBudget),
      allocatedBudget: Number(club.allocatedBudget),
      allocatedSpent: Number(club.allocatedSpent),
      lockedSponsor: Number(club.lockedSponsor),
      lockedAllocated: Number(club.lockedAllocated),
      sponsorAvailable,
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
      select: {
        clubId: true,
        club: {
          select: {
            isActive: true,
          },
        },
      },
    });

    if (!user) {
      throw new NotFoundException('User not found');
    }

    const [documents, club] = await Promise.all([
      this.prisma.document.groupBy({
        by: ['status'],
        where: {
          createdById: userId,
          status: { not: 'PREVIEW' as DocumentStatus },
        },
        _count: { status: true },
      }),
      user.clubId
        ? this.prisma.club.findUnique({
            where: { id: user.clubId },
            select: {
              sponsorBudget: true,
              allocatedBudget: true,
              allocatedSpent: true,
              lockedSponsor: true,
              lockedAllocated: true,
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
    const lockedSponsor = Number(club?.lockedSponsor || 0);
    const lockedAllocated = Number(club?.lockedAllocated || 0);
    const sponsorAvailable = sponsorBudget - lockedSponsor;
    const allocatedRemaining =
      allocatedBudget - allocatedSpent - lockedAllocated;
    const totalAvailable = sponsorAvailable + allocatedRemaining;

    return {
      documents: stats,
      budget: {
        sponsor: sponsorBudget,
        allocated: allocatedBudget,
        spent: allocatedSpent,
        lockedSponsor,
        lockedAllocated,
        sponsorAvailable,
        allocatedRemaining,
        totalAvailable,
      },
    };
  }

  // =========================
  // Documents list
  // =========================
  async getDocuments(userId: string, status?: DocumentStatus) {
    const where: Prisma.DocumentWhereInput = {
      createdById: userId,
    };

    if (status && Object.values(DocumentStatus).includes(status)) {
      where.status = status;
    } else {
      // Exclude PREVIEW documents from default listing
      where.status = { not: 'PREVIEW' as DocumentStatus };
    }

    return this.prisma.document
      .findMany({
        where,
        select: {
          id: true,
          title: true,
          type: true,
          proposalId: true,
          status: true,
          currentStep: true,
          pdfUrl: true,
          eventDate: true,
          metadata: true,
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
      })
      .then((documents) =>
        documents.map((document) => ({
          ...document,
          activeQueries: getActiveDocumentQueries(document.metadata),
        })),
      );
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
        proposal: {
          select: {
            id: true,
            title: true,
            metadata: true,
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

    // Convert S3 key to signed URL
    let pdfUrl: string | null = null;
    if (document.pdfUrl) {
      try {
        pdfUrl = await this.s3.getSignedUrl(document.pdfUrl);
      } catch (error) {
        console.error('Error generating signed URL:', error);
        // Fallback to the S3 key if signing fails
        pdfUrl = document.pdfUrl;
      }
    }

    return {
      ...document,
      deadline:
        document.type === DocumentType.FINANCIAL
          ? this.financialDeadline.getDeadlineSnapshot(document)
          : null,
      activeQueries: getActiveDocumentQueries(document.metadata),
      pdfUrl,
    };
  }

  // =========================
  // Stream document PDF
  // =========================
  async streamDocumentPdf(
    userId: string,
    documentId: string,
  ): Promise<Readable> {
    const document = await this.prisma.document.findUnique({
      where: { id: documentId },
      select: {
        pdfUrl: true,
        createdById: true,
      },
    });

    if (!document) {
      throw new NotFoundException('Document not found');
    }

    if (document.createdById !== userId) {
      throw new ForbiddenException('You do not have access to this document');
    }

    if (!document.pdfUrl) {
      throw new NotFoundException(
        'PDF not available for this document. Save to draft first.',
      );
    }

    // Stream the PDF from S3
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

  async getEligibleFinancialProposals(userId: string) {
    await this.financialDeadline.processPendingFinancialDeadlines();

    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        clubId: true,
        club: {
          select: {
            isActive: true,
          },
        },
      },
    });

    if (!user?.clubId) {
      throw new NotFoundException('Club not found for this user');
    }

    const proposals = await this.prisma.document.findMany({
      where: {
        createdById: userId,
        clubId: user.clubId,
        type: DocumentType.PROPOSAL,
        status: DocumentStatus.APPROVED,
      },
      select: {
        id: true,
        title: true,
        status: true,
        createdAt: true,
        submittedAt: true,
        eventDate: true,
        metadata: true,
        financialDocs: {
          orderBy: [{ updatedAt: 'desc' }, { createdAt: 'desc' }],
          select: {
            id: true,
            type: true,
            status: true,
            title: true,
            createdAt: true,
            updatedAt: true,
            deadlineAt: true,
            extendedDeadlineAt: true,
            isDeadlineExtended: true,
            submittedAt: true,
            club: {
              select: {
                isActive: true,
              },
            },
          },
        },
      },
      orderBy: {
        eventDate: 'desc',
      },
    });

    return proposals
      .filter((proposal) => this.hasProposalEventDatePassed(proposal))
      .map((proposal) => {
        const metadata =
          (proposal.metadata as Record<string, unknown> | null) || {};
        const officeUse =
          (metadata.officeUse as Record<string, unknown> | null) || {};
        const scheduleDateRaw =
          typeof metadata.scheduleDateRaw === 'string'
            ? metadata.scheduleDateRaw
            : null;
        const facultySignaturesRaw = metadata.facultySignatures;
        const facultySignatures = Array.isArray(facultySignaturesRaw)
          ? facultySignaturesRaw.filter(
              (
                signature,
              ): signature is {
                facultyId: string;
                designation: string;
                mobileNumber: string;
              } =>
                !!signature &&
                typeof signature === 'object' &&
                !Array.isArray(signature) &&
                typeof (signature as Record<string, unknown>).facultyId ===
                  'string' &&
                typeof (signature as Record<string, unknown>).designation ===
                  'string' &&
                typeof (signature as Record<string, unknown>).mobileNumber ===
                  'string',
            )
          : [];
        const existingFinancial = proposal.financialDocs[0] || null;
        const deadline = existingFinancial
          ? this.financialDeadline.getDeadlineSnapshot(existingFinancial)
          : this.financialDeadline.getProposalDeadlineSnapshot(
              proposal.eventDate ?? this.parseScheduleDateRaw(scheduleDateRaw),
            );
        const estimatedCost =
          Number(officeUse.proposedFromSponsor ?? 0) +
          Number(officeUse.proposedFromAllocated ?? 0);

        return {
          id: proposal.id,
          title: proposal.title,
          eventDate:
            proposal.eventDate ?? this.parseScheduleDateRaw(scheduleDateRaw),
          submittedAt: proposal.submittedAt,
          documentNumber: this.getStringValue(metadata.documentNumber),
          chapterCode: this.getStringValue(metadata.chapterCode),
          eventTitle:
            this.getStringValue(metadata.eventTitle) || proposal.title,
          estimatedCost,
          facultySignatures,
          needsDirectorSignature: metadata.needsDirectorSignature === true,
          deadline,
          clubIsActive: user.club?.isActive ?? true,
          existingFinancial: existingFinancial
            ? {
                id: existingFinancial.id,
                status: existingFinancial.status,
                title: existingFinancial.title,
                createdAt: existingFinancial.createdAt,
                updatedAt: existingFinancial.updatedAt,
                deadline,
                clubIsActive: existingFinancial.club.isActive,
              }
            : null,
          canCreateFinancial:
            !existingFinancial &&
            !deadline.isExpired &&
            (user.club?.isActive ?? true),
          canRetryFinancial:
            existingFinancial?.status === DocumentStatus.REJECTED &&
            !!deadline &&
            !deadline.isExpired &&
            existingFinancial.club.isActive,
        };
      });
  }

  private async getStudentUserWithClub(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: {
        club: true,
      },
    });

    if (!user || !user.club) {
      throw new NotFoundException('User or club not found');
    }

    return user as typeof user & {
      clubId: string;
      club: NonNullable<typeof user.club>;
    };
  }

  private async mapFacultySignatures(
    facultySignatures: Array<{
      facultyId: string;
      designation: string;
      mobileNumber: string;
    }>,
  ): Promise<FacultySignatureData[]> {
    const facultyIds = facultySignatures.map((f) => f.facultyId);
    const faculties = await this.prisma.user.findMany({
      where: { id: { in: facultyIds }, role: UserRole.FACULTY },
      select: { id: true, name: true, department: true },
    });

    return facultySignatures.map((sf) => {
      const faculty = faculties.find((f) => f.id === sf.facultyId);
      if (!faculty) {
        throw new BadRequestException(`Faculty not found: ${sf.facultyId}`);
      }
      return {
        facultyId: faculty.id,
        facultyName: faculty.name,
        department: faculty.department || '',
        designation: sf.designation,
        mobileNumber: sf.mobileNumber,
      };
    });
  }

  private getProposalFinancialSignatureConfig(
    metadata: Prisma.JsonValue | null,
    needsDirectorSignatureOverride?: boolean,
  ) {
    const proposalMetadata = (metadata as Record<string, unknown> | null) || {};
    const rawFacultySignatures = proposalMetadata.facultySignatures;
    const facultySignatures = Array.isArray(rawFacultySignatures)
      ? rawFacultySignatures
          .map((signature) => {
            if (
              !signature ||
              typeof signature !== 'object' ||
              Array.isArray(signature)
            ) {
              return null;
            }

            const record = signature as Record<string, unknown>;
            const facultyId = this.getStringValue(record.facultyId);
            const designation = this.getStringValue(record.designation);
            const mobileNumber = this.getStringValue(record.mobileNumber);

            if (!facultyId || !designation || !mobileNumber) {
              return null;
            }

            return {
              facultyId,
              designation,
              mobileNumber,
            };
          })
          .filter(
            (
              signature,
            ): signature is {
              facultyId: string;
              designation: string;
              mobileNumber: string;
            } => signature !== null,
          )
      : [];

    if (facultySignatures.length === 0) {
      throw new BadRequestException(
        'Linked proposal is missing faculty signatures for financial approval',
      );
    }

    return {
      facultySignatures,
      needsDirectorSignature:
        needsDirectorSignatureOverride ??
        proposalMetadata.needsDirectorSignature === true,
    };
  }

  private validateFinancialBillFile(file?: Express.Multer.File | null) {
    if (!file) {
      throw new BadRequestException('Merged bills PDF is required');
    }

    if (!isSafeFilename(file.originalname)) {
      throw new BadRequestException(
        'Bills file name contains invalid characters',
      );
    }

    validateFileType(file.mimetype, PDF_ALLOWED_TYPES);
    validateFileSize(file.size, PDF_MAX_SIZE);

    return file;
  }

  private async mergePdfBuffers(
    primaryPdfBuffer: Uint8Array,
    annexurePdfBuffer?: Uint8Array,
  ): Promise<Buffer> {
    if (!annexurePdfBuffer) {
      return Buffer.from(primaryPdfBuffer);
    }

    const primaryDoc = await PDFDocument.load(primaryPdfBuffer);
    const annexureDoc = await PDFDocument.load(annexurePdfBuffer);
    const annexurePages = await primaryDoc.copyPages(
      annexureDoc,
      annexureDoc.getPageIndices(),
    );

    annexurePages.forEach((page) => primaryDoc.addPage(page));

    return Buffer.from(await primaryDoc.save());
  }

  private buildPdfUploadFile(
    buffer: Buffer,
    filename: string,
  ): Express.Multer.File {
    return {
      buffer,
      mimetype: 'application/pdf',
      originalname: filename,
      size: buffer.length,
      fieldname: 'document',
      encoding: '7bit',
      stream: null as never,
      destination: '',
      filename,
      path: '',
    };
  }

  private getSafePdfFilename(name: string): string {
    return `${name.replace(/[^a-zA-Z0-9_-]/g, '_')}.pdf`;
  }

  private toJsonValue<T>(value: T): Prisma.InputJsonValue {
    return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
  }

  private normalizeDateDisplay(date: Date): string {
    return date.toLocaleDateString('en-IN', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    });
  }

  private async prepareFinancialPdfData(
    userId: string,
    dto: CreateFinancialDocumentDto,
    existingDocumentId?: string,
  ): Promise<{
    pdfData: FinancialApprovalDocumentData;
    user: {
      id: string;
      clubId: string;
      club: {
        id: string;
        name: string;
      };
    };
    proposal: {
      id: string;
      title: string;
      eventDate: Date | null;
      createdById: string;
      createdAt: Date;
      metadata: Prisma.JsonValue | null;
      submittedAt: Date | null;
      financialDocs: Array<{ id: string; status: DocumentStatus }>;
    };
    supplierItems: FinancialSupplierItem[];
    inheritedFacultySignatures: Array<{
      facultyId: string;
      designation: string;
      mobileNumber: string;
    }>;
    needsDirectorSignature: boolean;
  }> {
    const dtoRecord = dto as unknown as Record<string, unknown>;
    const dtoDocumentId =
      typeof dtoRecord.documentId === 'string'
        ? dtoRecord.documentId
        : undefined;
    const currentFinancialDocumentId = existingDocumentId ?? dtoDocumentId;
    const user = await this.getStudentUserWithClub(userId);
    const proposal = await this.prisma.document.findFirst({
      where: {
        id: dto.proposalId,
        createdById: userId,
        clubId: user.clubId,
        type: DocumentType.PROPOSAL,
        status: DocumentStatus.APPROVED,
      },
      select: {
        id: true,
        title: true,
        eventDate: true,
        createdById: true,
        metadata: true,
        submittedAt: true,
        createdAt: true,
        financialDocs: {
          where: {
            status: {
              in: [
                DocumentStatus.PREVIEW,
                DocumentStatus.DRAFT,
                DocumentStatus.IN_PROGRESS,
                DocumentStatus.APPROVED,
              ],
            },
          },
          select: {
            id: true,
            status: true,
          },
        },
      },
    });

    if (!proposal) {
      throw new NotFoundException(
        'Approved proposal not found for financial document creation',
      );
    }

    const proposalEventDateString = this.getProposalEventDateString(proposal);

    if (!proposalEventDateString) {
      throw new BadRequestException('Proposal event date is missing');
    }

    if (proposalEventDateString >= this.getCurrentIndianDateString()) {
      throw new BadRequestException(
        'Financial document can only be created after the proposal event date',
      );
    }

    const duplicateFinancial = proposal.financialDocs.find(
      (doc) =>
        doc.status !== DocumentStatus.REJECTED &&
        doc.id !== currentFinancialDocumentId,
    );
    if (duplicateFinancial) {
      throw new BadRequestException(
        'A financial document already exists for this proposal',
      );
    }

    const proposalMetadata =
      (proposal.metadata as Record<string, unknown> | null) || {};
    const proposalOfficeUse =
      (proposalMetadata.officeUse as Record<string, unknown> | null) || {};
    const inheritedSignatureConfig = this.getProposalFinancialSignatureConfig(
      proposal.metadata,
      dto.needsDirectorSignature,
    );
    const facultySignatures = await this.mapFacultySignatures(
      inheritedSignatureConfig.facultySignatures,
    );
    const supplierItems = dto.supplierItems.map((item) => ({
      supplierName: item.supplierName,
      quantity: item.quantity,
      rateWithGst: item.rateWithGst,
      totalAmount: item.totalAmount,
      remarks: item.remarks || '',
    }));
    const estimatedCost =
      Number(proposalOfficeUse.proposedFromSponsor ?? 0) +
      Number(proposalOfficeUse.proposedFromAllocated ?? 0);
    const financialLimit =
      Number(user.club.allocatedBudget) +
      Number(user.club.sponsorBudget) +
      estimatedCost;
    const grandTotal = supplierItems.reduce(
      (sum, item) => sum + item.totalAmount,
      0,
    );

    if (grandTotal > financialLimit) {
      throw new BadRequestException(
        `Supplier total amount cannot exceed Rs ${financialLimit.toLocaleString('en-IN')}`,
      );
    }

    return {
      pdfData: {
        documentNumber: this.getStringValue(proposalMetadata.documentNumber),
        submissionDate: this.normalizeDateDisplay(new Date()),
        departmentName: 'Student Council',
        clubName: user.club.name,
        itemName:
          this.getStringValue(proposalMetadata.eventTitle) || proposal.title,
        approvalNoteNumber: this.getStringValue(
          proposalMetadata.documentNumber,
        ),
        approvalNoteDate: proposal.submittedAt
          ? this.normalizeDateDisplay(proposal.submittedAt)
          : this.normalizeDateDisplay(proposal.createdAt ?? new Date()),
        estimatedCost,
        budgetHead: this.getStringValue(proposalMetadata.chapterCode),
        tenderId: dto.tenderId,
        tenderRefNo: dto.tenderRefNo,
        modeOfProcurement: dto.modeOfProcurement,
        supplierItems,
        facultySignatures,
        needsDirectorSignature: inheritedSignatureConfig.needsDirectorSignature,
      },
      user: {
        id: user.id,
        clubId: user.clubId,
        club: {
          id: user.club.id,
          name: user.club.name,
        },
      },
      proposal,
      supplierItems,
      inheritedFacultySignatures: inheritedSignatureConfig.facultySignatures,
      needsDirectorSignature: inheritedSignatureConfig.needsDirectorSignature,
    };
  }

  // =========================
  // Generate PDF data from DTO
  // =========================
  private async preparePdfData(
    userId: string,
    dto: CreateDocumentDto,
  ): Promise<{
    pdfData: EventDocumentData;
    user: {
      id: string;
      clubId: string;
      club: {
        id: string;
        name: string;
        allocatedBudget: Prisma.Decimal;
        allocatedSpent: Prisma.Decimal;
        sponsorBudget: Prisma.Decimal;
      };
    };
  }> {
    const user = await this.getStudentUserWithClub(userId);

    // Validate budget constraints
    const allocatedRemaining =
      Number(user.club.allocatedBudget) - Number(user.club.allocatedSpent);

    if (dto.officeUse.proposedFromSponsor > Number(user.club.sponsorBudget)) {
      throw new BadRequestException(
        'Proposed sponsor budget exceeds available sponsor budget',
      );
    }

    if (dto.officeUse.proposedFromAllocated > allocatedRemaining) {
      throw new BadRequestException(
        'Proposed allocated budget exceeds remaining allocated budget',
      );
    }

    // Fetch faculty details
    const facultySignatures = await this.mapFacultySignatures(
      dto.facultySignatures,
    );

    // Prepare PDF data
    const pdfData: EventDocumentData = {
      documentNumber: dto.documentNumber,
      date: new Date().toLocaleDateString('en-IN'),
      subject: dto.subject,
      chapterName: user.club.name,
      chapterCode: dto.chapterCode,
      scheduleDate: dto.scheduleDate,
      eventVenue: dto.eventVenue,
      eventTitle: dto.eventTitle,
      eventCategory: dto.eventCategory,
      briefDescription: dto.briefDescription,
      objectives: dto.objectives,
      targetAudience: dto.targetAudience,
      expectedParticipants: dto.expectedParticipants,
      judges: dto.judges,
      financialItems: dto.financialItems,
      studentSignature: dto.studentSignature,
      facultySignatures,
      officeUse: {
        totalAllocatedBudget: Number(user.club.allocatedBudget),
        allocatedSpent: Number(user.club.allocatedSpent),
        sponsorBudget: Number(user.club.sponsorBudget),
        proposedFromSponsor: dto.officeUse.proposedFromSponsor,
        proposedFromAllocated: dto.officeUse.proposedFromAllocated,
      },
      needsDirectorSignature: dto.needsDirectorSignature,
    };

    return {
      pdfData,
      user,
    };
  }

  // =========================
  // Embed student signature into PDF buffer
  // =========================
  private async embedStudentSignatureIntoPdf(
    pdfBuffer: Buffer,
    userId: string,
  ): Promise<Buffer> {
    // Check if user has a signature uploaded
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { signatureUrl: true },
    });

    if (!user?.signatureUrl) {
      // No signature uploaded — return unsigned PDF
      return pdfBuffer;
    }

    try {
      // Detect student_signature anchor in the PDF
      const pdfUint8 = new Uint8Array(pdfBuffer);
      const anchorPositions =
        await this.anchorLocator.findAnchorPositions(pdfUint8);

      const studentAnchor = anchorPositions.get('student_signature');
      if (!studentAnchor) {
        // No anchor found — return unsigned PDF
        console.warn(
          'student_signature anchor not found in PDF, skipping embedding',
        );
        return pdfBuffer;
      }

      const coords: SignatureCoordinates = {
        page: studentAnchor.page,
        x: studentAnchor.x,
        y: studentAnchor.y,
        width: studentAnchor.width,
        height: studentAnchor.height,
      };

      // Download student signature image from S3
      const signatureImageBuffer = await this.s3.getFileBuffer(
        user.signatureUrl,
      );

      // Embed signature at the detected coordinates
      const signedPdf =
        await this.signatureEmbedding.embedSignatureAtCoordinates(
          pdfUint8,
          signatureImageBuffer,
          coords,
        );

      return Buffer.from(signedPdf);
    } catch (error) {
      console.error(
        'Failed to embed student signature, saving unsigned PDF:',
        error,
      );
      return pdfBuffer;
    }
  }

  // =========================
  // Generate PDF preview (no S3 save)
  // =========================
  async generateDocumentPdf(
    userId: string,
    dto: CreateDocumentDto,
  ): Promise<Buffer> {
    const { pdfData } = await this.preparePdfData(userId, dto);
    return await generateEventPDF(pdfData);
  }

  async generateFinancialDocumentPdf(
    userId: string,
    dto: CreateFinancialDocumentDto,
    billsPdf?: Express.Multer.File,
  ): Promise<Buffer> {
    const { pdfData } = await this.prepareFinancialPdfData(userId, dto);
    const basePdf = await generateFinancialApprovalPDF(pdfData);
    const billsFile = this.validateFinancialBillFile(billsPdf);
    return await this.mergePdfBuffers(basePdf, billsFile.buffer);
  }

  // =========================
  // Create PREVIEW Document (metadata only, no PDF/S3)
  // =========================
  async createPreviewDocument(userId: string, dto: CreateDocumentDto) {
    // Validate budget + get user data (reuses existing logic)
    const { user } = await this.preparePdfData(userId, dto);

    // Create document with PREVIEW status — no PDF, no S3
    const document = await this.prisma.document.create({
      data: {
        title: dto.eventTitle,
        clubId: user.clubId,
        createdById: userId,
        status: 'PREVIEW' as DocumentStatus,
        currentStep: 0,
        pdfUrl: null,
        eventDate: this.parseScheduleDateRaw(dto.scheduleDateRaw),
        // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
        metadata: JSON.parse(JSON.stringify(dto)),
        // Create workflow steps (they'll be used when converting to DRAFT/IN_PROGRESS)
        steps: {
          create: [
            { stepOrder: 1, assignedRole: UserRole.OFFICE_CLERK },
            { stepOrder: 2, assignedRole: UserRole.CHAIRMAN_F_SW },
            { stepOrder: 3, assignedRole: UserRole.ASSOCIATE_DEAN_SW },
            { stepOrder: 4, assignedRole: UserRole.DEAN_SW },
          ],
        },
      },
      include: {
        steps: true,
      },
    });

    // No audit log for PREVIEW

    return {
      message: 'Preview document saved',
      document: {
        id: document.id,
        title: document.title,
        status: document.status,
      },
    };
  }

  // =========================
  // Create Document with PDF
  // =========================
  async createDocument(
    userId: string,
    dto: CreateDocumentDto,
    initialStatus: DocumentStatus = DocumentStatus.DRAFT,
  ) {
    const { pdfData, user } = await this.preparePdfData(userId, dto);

    // Generate PDF
    const rawPdfBuffer: Buffer = await generateEventPDF(pdfData);

    // Embed student signature into PDF for draft persistence
    const pdfBuffer = await this.embedStudentSignatureIntoPdf(
      rawPdfBuffer,
      userId,
    );

    // Upload PDF to S3
    const pdfFile: Express.Multer.File = {
      buffer: pdfBuffer,
      mimetype: 'application/pdf',
      originalname: `${dto.documentNumber.replace(/\//g, '_')}.pdf`,
      size: pdfBuffer.length,
      fieldname: 'document',
      encoding: '7bit',
      // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
      stream: null as any,
      destination: '',
      filename: `${dto.documentNumber.replace(/\//g, '_')}.pdf`,
      path: '',
    };

    const pdfKey = await this.s3.uploadDocument(pdfFile);

    // Create document in database
    const document = await this.prisma.document.create({
      data: {
        title: dto.eventTitle,
        clubId: user.clubId,
        createdById: userId,
        status: initialStatus,
        currentStep: initialStatus === DocumentStatus.IN_PROGRESS ? 1 : 0,
        pdfUrl: pdfKey,
        eventDate: this.parseScheduleDateRaw(dto.scheduleDateRaw),
        // Store form data for editing drafts later
        // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
        metadata: JSON.parse(JSON.stringify(dto)),
        // Create workflow steps
        steps: {
          create: [
            { stepOrder: 1, assignedRole: UserRole.OFFICE_CLERK },
            { stepOrder: 2, assignedRole: UserRole.CHAIRMAN_F_SW },
            { stepOrder: 3, assignedRole: UserRole.ASSOCIATE_DEAN_SW },
            { stepOrder: 4, assignedRole: UserRole.DEAN_SW },
          ],
        },
      },
      include: {
        steps: true,
      },
    });

    // Log audit only when submitting (not for drafts)
    if (initialStatus === DocumentStatus.IN_PROGRESS) {
      await this.audit.log({
        userId,
        action: AuditAction.SUBMITTED,
        documentId: document.id,
        meta: { documentNumber: dto.documentNumber, title: dto.eventTitle },
      });
    }

    return {
      message: 'Document created successfully',
      document: {
        id: document.id,
        title: document.title,
        status: document.status,
        pdfUrl: await this.s3.getSignedUrl(pdfKey),
      },
    };
  }

  async createFinancialDocument(
    userId: string,
    dto: CreateFinancialDocumentDto,
    billsPdf: Express.Multer.File,
    initialStatus: DocumentStatus = DocumentStatus.DRAFT,
  ) {
    const billsFile = this.validateFinancialBillFile(billsPdf);
    const {
      pdfData,
      user,
      proposal,
      supplierItems,
      inheritedFacultySignatures,
      needsDirectorSignature,
    } = await this.prepareFinancialPdfData(userId, dto);

    const proposalDeadline = this.financialDeadline.getProposalDeadlineSnapshot(
      proposal.eventDate,
    );
    if (proposalDeadline.isExpired) {
      throw new BadRequestException(
        'The 30 day financial approval window from the event date has expired.',
      );
    }

    const rawPdfBuffer = await generateFinancialApprovalPDF(pdfData);
    const mergedPdfBuffer = await this.mergePdfBuffers(
      rawPdfBuffer,
      billsFile.buffer,
    );

    const pdfKey = await this.s3.uploadDocument(
      this.buildPdfUploadFile(
        mergedPdfBuffer,
        this.getSafePdfFilename(`financial_${proposal.id}`),
      ),
    );

    const workflowSteps = this.slotGenerator.generateWorkflowSteps(
      inheritedFacultySignatures.map((signature) => signature.facultyId),
      DocumentType.FINANCIAL,
    );
    let createFacultyIndex = 0;

    const document = await this.prisma.document.create({
      data: {
        title: `${pdfData.itemName} Financial Approval`,
        type: DocumentType.FINANCIAL,
        proposalId: proposal.id,
        clubId: user.clubId,
        createdById: userId,
        status: initialStatus,
        currentStep: initialStatus === DocumentStatus.IN_PROGRESS ? 1 : 0,
        pdfUrl: pdfKey,
        eventDate: proposal.eventDate,
        totalAmount: supplierItems.reduce(
          (sum, item) => sum + item.totalAmount,
          0,
        ),
        metadata: this.toJsonValue({
          tenderId: dto.tenderId,
          tenderRefNo: dto.tenderRefNo,
          modeOfProcurement: dto.modeOfProcurement,
          supplierItems,
          facultySignatures: inheritedFacultySignatures,
          needsDirectorSignature,
          billsPdfFileName: billsFile.originalname,
        }),
        steps: {
          create: workflowSteps.map((step) => {
            const assignedUserId =
              step.assignedRole === UserRole.FACULTY
                ? inheritedFacultySignatures[createFacultyIndex++]?.facultyId ||
                  null
                : null;

            return {
              stepOrder: step.stepOrder,
              assignedRole: step.assignedRole,
              assignedUserId,
            };
          }),
        },
      },
      include: {
        steps: true,
      },
    });

    await this.audit.log({
      userId,
      action: AuditAction.FINANCIAL_CREATED,
      documentId: document.id,
      meta: {
        proposalId: proposal.id,
        title: document.title,
      },
    });

    await this.financialDeadline.initializeFinancialDeadline(
      document.id,
      proposal.eventDate,
    );

    return {
      message: 'Financial document created successfully',
      document: {
        id: document.id,
        title: document.title,
        status: document.status,
        pdfUrl: await this.s3.getSignedUrl(pdfKey),
      },
    };
  }

  // =========================
  // Update document (PREVIEW or DRAFT)
  // =========================
  async updateDocument(
    userId: string,
    documentId: string,
    dto: CreateDocumentDto,
    newStatus?: DocumentStatus,
  ) {
    // Get existing document
    const document = await this.prisma.document.findUnique({
      where: { id: documentId },
      select: {
        id: true,
        status: true,
        createdById: true,
        pdfUrl: true,
      },
    });

    if (!document) {
      throw new NotFoundException('Document not found');
    }

    if (document.createdById !== userId) {
      throw new ForbiddenException(
        'You do not have permission to update this document',
      );
    }

    if (
      document.status !== DocumentStatus.DRAFT &&
      document.status !== DocumentStatus.PREVIEW
    ) {
      throw new BadRequestException(
        'Only draft or preview documents can be updated',
      );
    }

    // Determine target status
    const targetStatus = newStatus || document.status;

    // If staying in PREVIEW, just update metadata (no PDF/S3)
    if (targetStatus === DocumentStatus.PREVIEW) {
      // Just validate budget + data
      await this.preparePdfData(userId, dto);

      const updatedDocument = await this.prisma.document.update({
        where: { id: documentId },
        data: {
          title: dto.eventTitle,
          status: 'PREVIEW' as DocumentStatus,
          eventDate: this.parseScheduleDateRaw(dto.scheduleDateRaw),
          // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
          metadata: JSON.parse(JSON.stringify(dto)),
          updatedAt: new Date(),
        },
      });

      return {
        message: 'Preview document updated',
        document: {
          id: updatedDocument.id,
          title: updatedDocument.title,
          status: updatedDocument.status,
        },
      };
    }

    // Target is DRAFT or IN_PROGRESS — generate PDF + S3
    const { pdfData } = await this.preparePdfData(userId, dto);
    const rawPdfBuffer: Buffer = await generateEventPDF(pdfData);

    // Embed student signature into the PDF
    const pdfBuffer = await this.embedStudentSignatureIntoPdf(
      rawPdfBuffer,
      userId,
    );

    // Upload new PDF to S3
    const pdfFile: Express.Multer.File = {
      buffer: pdfBuffer,
      mimetype: 'application/pdf',
      originalname: `${dto.documentNumber.replace(/\//g, '_')}.pdf`,
      size: pdfBuffer.length,
      fieldname: 'document',
      encoding: '7bit',
      // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
      stream: null as any,
      destination: '',
      filename: `${dto.documentNumber.replace(/\//g, '_')}.pdf`,
      path: '',
    };

    const newPdfKey = await this.s3.uploadDocument(pdfFile);

    // Delete old PDF from S3 if it exists
    if (document.pdfUrl) {
      await this.s3.deleteFile(document.pdfUrl);
    }

    // Update document in database
    const updatedDocument = await this.prisma.document.update({
      where: { id: documentId },
      data: {
        title: dto.eventTitle,
        pdfUrl: newPdfKey,
        status: targetStatus,
        currentStep: targetStatus === DocumentStatus.IN_PROGRESS ? 1 : 0,
        eventDate: this.parseScheduleDateRaw(dto.scheduleDateRaw),
        // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
        metadata: JSON.parse(JSON.stringify(dto)),
        updatedAt: new Date(),
      },
    });

    // Log audit only when submitting (not for draft updates)
    if (targetStatus === DocumentStatus.IN_PROGRESS) {
      await this.audit.log({
        userId,
        action: AuditAction.SUBMITTED,
        documentId: document.id,
        meta: { documentNumber: dto.documentNumber, title: dto.eventTitle },
      });
    }

    return {
      message: 'Document updated successfully',
      document: {
        id: updatedDocument.id,
        title: updatedDocument.title,
        status: updatedDocument.status,
        pdfUrl: await this.s3.getSignedUrl(newPdfKey),
      },
    };
  }

  async updateFinancialDocument(
    userId: string,
    documentId: string,
    dto: CreateFinancialDocumentDto,
    billsPdf: Express.Multer.File,
  ) {
    const existingDocument = await this.prisma.document.findUnique({
      where: { id: documentId },
      select: {
        id: true,
        type: true,
        status: true,
        createdById: true,
        pdfUrl: true,
        proposalId: true,
        deadlineAt: true,
        extendedDeadlineAt: true,
        isDeadlineExtended: true,
        submittedAt: true,
      },
    });

    if (!existingDocument) {
      throw new NotFoundException('Financial document not found');
    }

    if (existingDocument.createdById !== userId) {
      throw new ForbiddenException(
        'You do not have permission to update this financial document',
      );
    }

    if (existingDocument.type !== DocumentType.FINANCIAL) {
      throw new BadRequestException('Document is not a financial document');
    }

    if (
      existingDocument.status !== DocumentStatus.DRAFT &&
      existingDocument.status !== DocumentStatus.REJECTED
    ) {
      throw new BadRequestException(
        'Only financial draft or rejected documents can be updated',
      );
    }

    await this.financialDeadline.processPendingFinancialDeadlines();

    const deadline =
      this.financialDeadline.getDeadlineSnapshot(existingDocument);
    if (deadline.isExpired) {
      throw new BadRequestException(
        'Financial approval deadline has expired. This document can no longer be edited.',
      );
    }

    const billsFile = this.validateFinancialBillFile(billsPdf);
    const {
      pdfData,
      proposal,
      supplierItems,
      inheritedFacultySignatures,
      needsDirectorSignature,
    } = await this.prepareFinancialPdfData(userId, dto, documentId);

    if (existingDocument.proposalId !== proposal.id) {
      throw new BadRequestException(
        'Financial document proposal link cannot be changed',
      );
    }

    const rawPdfBuffer = await generateFinancialApprovalPDF(pdfData);
    const mergedPdfBuffer = await this.mergePdfBuffers(
      rawPdfBuffer,
      billsFile.buffer,
    );

    const newPdfKey = await this.s3.uploadDocument(
      this.buildPdfUploadFile(
        mergedPdfBuffer,
        this.getSafePdfFilename(`financial_${proposal.id}`),
      ),
    );

    if (existingDocument.pdfUrl) {
      await this.s3.deleteFile(existingDocument.pdfUrl).catch(() => undefined);
    }

    const workflowSteps = this.slotGenerator.generateWorkflowSteps(
      inheritedFacultySignatures.map((signature) => signature.facultyId),
      DocumentType.FINANCIAL,
    );

    const updatedDocument = await this.prisma.$transaction(async (tx) => {
      let updateFacultyIndex = 0;

      await tx.documentFlowStep.deleteMany({
        where: { documentId },
      });

      await tx.documentSlot.deleteMany({
        where: { documentId },
      });

      await tx.documentFlowStep.createMany({
        data: workflowSteps.map((step) => {
          const assignedUserId =
            step.assignedRole === UserRole.FACULTY
              ? inheritedFacultySignatures[updateFacultyIndex++]?.facultyId ||
                null
              : null;

          return {
            documentId,
            stepOrder: step.stepOrder,
            assignedRole: step.assignedRole,
            assignedUserId,
          };
        }),
      });

      return tx.document.update({
        where: { id: documentId },
        data: {
          title: `${pdfData.itemName} Financial Approval`,
          status: DocumentStatus.DRAFT,
          currentStep: 0,
          pdfUrl: newPdfKey,
          eventDate: proposal.eventDate,
          totalAmount: supplierItems.reduce(
            (sum, item) => sum + item.totalAmount,
            0,
          ),
          metadata: this.toJsonValue({
            tenderId: dto.tenderId,
            tenderRefNo: dto.tenderRefNo,
            modeOfProcurement: dto.modeOfProcurement,
            supplierItems,
            facultySignatures: inheritedFacultySignatures,
            needsDirectorSignature,
            billsPdfFileName: billsFile.originalname,
          }),
          submittedAt: null,
          updatedAt: new Date(),
        },
      });
    });

    return {
      message: 'Financial document updated successfully',
      document: {
        id: updatedDocument.id,
        title: updatedDocument.title,
        status: updatedDocument.status,
        pdfUrl: await this.s3.getSignedUrl(newPdfKey),
      },
    };
  }

  // =========================
  // Delete draft/preview document
  // =========================
  async deleteDraftDocument(userId: string, documentId: string) {
    const document = await this.prisma.document.findUnique({
      where: { id: documentId },
      select: {
        id: true,
        status: true,
        createdById: true,
        pdfUrl: true,
        title: true,
      },
    });

    if (!document) {
      throw new NotFoundException('Document not found');
    }

    if (document.createdById !== userId) {
      throw new ForbiddenException(
        'You do not have permission to delete this document',
      );
    }

    if (
      document.status !== DocumentStatus.DRAFT &&
      document.status !== DocumentStatus.PREVIEW
    ) {
      throw new BadRequestException(
        'Only draft or preview documents can be deleted',
      );
    }

    // Delete PDF from S3 (ignore errors if file doesn't exist)
    if (document.pdfUrl) {
      try {
        await this.s3.deleteFile(document.pdfUrl);
      } catch {
        // Ignore errors if file doesn't exist, it's already gone
      }
    }

    // Delete document and its related records in a transaction
    await this.prisma.$transaction(async (tx) => {
      // Delete DocumentFlowStep records
      await tx.documentFlowStep.deleteMany({
        where: { documentId },
      });

      // Delete DocumentSlot records
      await tx.documentSlot.deleteMany({
        where: { documentId },
      });

      // Delete the document itself
      await tx.document.delete({
        where: { id: documentId },
      });
    });

    // No audit log for draft deletion

    return {
      message: 'Document deleted successfully',
    };
  }

  // =========================
  // Submit draft document
  // =========================
  async submitDraftDocument(userId: string, documentId: string) {
    const document = await this.prisma.document.findUnique({
      where: { id: documentId },
      select: {
        id: true,
        status: true,
        createdById: true,
        title: true,
      },
    });

    if (!document) {
      throw new NotFoundException('Document not found');
    }

    if (document.createdById !== userId) {
      throw new ForbiddenException(
        'You do not have permission to submit this document',
      );
    }

    if (document.status !== DocumentStatus.DRAFT) {
      throw new BadRequestException('Only draft documents can be submitted');
    }

    // Update status to IN_PROGRESS
    const updated = await this.prisma.document.update({
      where: { id: documentId },
      data: {
        status: DocumentStatus.IN_PROGRESS,
      },
    });

    // Log audit
    await this.audit.log({
      userId,
      action: AuditAction.SUBMITTED,
      documentId: document.id,
      meta: { title: document.title },
    });

    return {
      message: 'Document submitted successfully',
      document: {
        id: updated.id,
        title: updated.title,
        status: updated.status,
      },
    };
  }

  private parseScheduleDateRaw(scheduleDateRaw?: string | null): Date | null {
    if (!scheduleDateRaw) {
      return null;
    }

    return new Date(`${scheduleDateRaw}T12:00:00.000Z`);
  }

  private getCurrentIndianDateString() {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: StudentService.INDIAN_TIME_ZONE,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
  }

  private getDateStringInIndia(date: Date) {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: StudentService.INDIAN_TIME_ZONE,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(date);
  }

  private getProposalEventDateString(proposal: {
    eventDate: Date | null;
    metadata?: Prisma.JsonValue | null;
  }) {
    if (proposal.eventDate) {
      return this.getDateStringInIndia(new Date(proposal.eventDate));
    }

    const metadata =
      (proposal.metadata as Record<string, unknown> | null) || null;
    const scheduleDateRaw = metadata?.scheduleDateRaw;

    return typeof scheduleDateRaw === 'string' ? scheduleDateRaw : null;
  }

  private getStringValue(value: unknown) {
    return typeof value === 'string' ? value : '';
  }

  private hasProposalEventDatePassed(proposal: {
    eventDate: Date | null;
    metadata?: Prisma.JsonValue | null;
  }) {
    const proposalEventDateString = this.getProposalEventDateString(proposal);

    if (!proposalEventDateString) {
      return false;
    }

    return proposalEventDateString < this.getCurrentIndianDateString();
  }
}
