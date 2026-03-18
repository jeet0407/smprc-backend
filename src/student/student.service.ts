import {
  Injectable,
  NotFoundException,
  ForbiddenException,
  BadRequestException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { S3Service } from '../s3/s3.service';
import { AuditService } from '../audit/audit.service';
import { DocumentStatus, UserRole, AuditAction, Prisma } from '@prisma/client';
import { CreateDocumentDto } from './dto/create-document.dto';
import { isValidImageBuffer, isSafeFilename } from '../common/sanitize';
import {
  generateEventPDF,
  type EventDocumentData,
  type FacultySignatureData,
} from './pdf';
import { PdfAnchorLocatorService } from './services/pdf-anchor-locator.service';
import {
  SignatureEmbeddingService,
  type SignatureCoordinates,
} from './services/signature-embedding.service';
import { Readable } from 'stream';

@Injectable()
export class StudentService {
  constructor(
    private prisma: PrismaService,
    private s3: S3Service,
    private audit: AuditService,
    private anchorLocator: PdfAnchorLocatorService,
    private signatureEmbedding: SignatureEmbeddingService,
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
    const where: Prisma.DocumentWhereInput = {
      createdById: userId,
    };

    if (status && Object.values(DocumentStatus).includes(status)) {
      where.status = status;
    } else {
      // Exclude PREVIEW documents from default listing
      where.status = { not: 'PREVIEW' as DocumentStatus };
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
    // Get user and club data
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: {
        club: true,
      },
    });

    if (!user || !user.club) {
      throw new NotFoundException('User or club not found');
    }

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
    const facultyIds = dto.facultySignatures.map((f) => f.facultyId);
    const faculties = await this.prisma.user.findMany({
      where: { id: { in: facultyIds }, role: UserRole.FACULTY },
      select: { id: true, name: true, department: true },
    });

    const facultySignatures: FacultySignatureData[] = dto.facultySignatures.map(
      (sf) => {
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
      },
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
      user: user as typeof user & {
        clubId: string;
        club: NonNullable<typeof user.club>;
      },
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
}
