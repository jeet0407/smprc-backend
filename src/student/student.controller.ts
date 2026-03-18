import {
  Controller,
  Get,
  Post,
  Body,
  UseGuards,
  Req,
  Query,
  Param,
  Patch,
  Delete,
  UseInterceptors,
  UploadedFile,
  BadRequestException,
  Res,
  StreamableFile,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { StudentService } from './student.service';
import { JwtAuthGuard } from '../common/guards/jwt.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { UserRole, DocumentStatus } from '@prisma/client';
import { CreateDocumentDto } from './dto/create-document.dto';
import { SubmitDocumentDto } from './dto/submit-document.dto';
import { ApproveDocumentDto } from './dto/approve-document.dto';
import { RejectDocumentDto } from './dto/reject-document.dto';
import { DocumentSubmissionService } from './services/document-submission.service';
import { ApprovalService } from './services/approval.service';
import { RejectionService } from './services/rejection.service';
import type { Request, Response } from 'express';
import { Readable } from 'stream';

@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.STUDENT_HEAD)
@Controller('student')
export class StudentController {
  constructor(
    private readonly studentService: StudentService,
    private readonly documentSubmission: DocumentSubmissionService,
    private readonly approvalService: ApprovalService,
    private readonly rejectionService: RejectionService,
  ) {}

  // Profile
  @Get('profile')
  getProfile(@Req() req: Request) {
    return this.studentService.getProfile(req.user!.id);
  }

  // Club details + budget
  @Get('club')
  getClubDetails(@Req() req: Request) {
    return this.studentService.getClubDetails(req.user!.id);
  }

  // Documents list
  @Get('documents')
  getDocuments(@Req() req: Request, @Query('status') status?: DocumentStatus) {
    return this.studentService.getDocuments(req.user!.id, status);
  }

  // Single document details
  @Get('documents/:id')
  getDocumentDetails(@Req() req: Request, @Param('id') documentId: string) {
    return this.studentService.getDocumentDetails(req.user!.id, documentId);
  }

  // Stream document PDF
  @Get('documents/:id/pdf')
  async streamDocumentPdf(
    @Req() req: Request,
    @Param('id') documentId: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    const stream = await this.studentService.streamDocumentPdf(
      req.user!.id,
      documentId,
    );
    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="document-${documentId}.pdf"`,
    });
    return new StreamableFile(stream);
  }

  // Dashboard stats
  @Get('dashboard/stats')
  getDashboardStats(@Req() req: Request) {
    return this.studentService.getDashboardStats(req.user!.id);
  }

  // Upload signature
  @Patch('signature')
  @UseInterceptors(
    FileInterceptor('signature', {
      limits: { fileSize: 1 * 1024 * 1024 }, // 1MB limit
      fileFilter: (req, file, cb) => {
        if (!file.mimetype.match(/^image\/(png|jpeg|jpg|webp|svg\+xml)$/)) {
          cb(
            new BadRequestException(
              'Only PNG, JPG, JPEG, WEBP, and SVG images are allowed',
            ),
            false,
          );
        } else {
          cb(null, true);
        }
      },
    }),
  )
  async uploadSignature(
    @Req() req: Request,
    @UploadedFile() file: Express.Multer.File,
  ) {
    if (!file) {
      throw new BadRequestException('Signature file is required');
    }
    return this.studentService.uploadSignature(req.user!.id, file);
  }

  // Get signature
  @Get('signature')
  getSignature(@Req() req: Request) {
    return this.studentService.getSignature(req.user!.id);
  }

  // Preview document PDF without saving
  @Post('documents/preview')
  async previewDocument(
    @Req() req: Request,
    @Body() dto: CreateDocumentDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    const pdfBuffer = await this.studentService.generateDocumentPdf(
      req.user!.id,
      dto,
    );
    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': 'inline; filename="preview.pdf"',
    });
    return new StreamableFile(Readable.from(pdfBuffer));
  }

  // Create new document with PDF generation (or preview-only with metadata)
  @Post('documents')
  createDocument(
    @Req() req: Request,
    @Body() dto: CreateDocumentDto,
    @Query('status') status?: DocumentStatus,
  ) {
    if (status === DocumentStatus.PREVIEW) {
      return this.studentService.createPreviewDocument(req.user!.id, dto);
    }
    const initialStatus =
      status === DocumentStatus.IN_PROGRESS
        ? DocumentStatus.IN_PROGRESS
        : DocumentStatus.DRAFT;
    return this.studentService.createDocument(req.user!.id, dto, initialStatus);
  }

  // Update document (handles PREVIEW and DRAFT)
  @Patch('documents/:id')
  updateDraftDocument(
    @Req() req: Request,
    @Param('id') documentId: string,
    @Body() dto: CreateDocumentDto,
    @Query('status') status?: DocumentStatus,
  ) {
    // PREVIEW→DRAFT conversion or updating a PREVIEW/DRAFT
    const newStatus =
      status === DocumentStatus.IN_PROGRESS
        ? DocumentStatus.IN_PROGRESS
        : status === DocumentStatus.DRAFT
          ? DocumentStatus.DRAFT
          : undefined; // let service decide
    return this.studentService.updateDocument(
      req.user!.id,
      documentId,
      dto,
      newStatus,
    );
  }

  // Delete draft document
  @Delete('documents/:id')
  deleteDocument(@Req() req: Request, @Param('id') documentId: string) {
    return this.studentService.deleteDraftDocument(req.user!.id, documentId);
  }

  // Submit draft document for approval workflow (with signature)
  @Post('documents/submit')
  submitDocument(@Req() req: Request, @Body() dto: SubmitDocumentDto) {
    return this.documentSubmission.submitDocument(req.user!.id, dto);
  }

  // Approve document at current step (adds signature)
  @Post('documents/:id/approve')
  approveDocument(
    @Req() req: Request,
    @Param('id') documentId: string,
    @Body() dto: ApproveDocumentDto,
  ) {
    return this.approvalService.approveDocument(
      req.user!.id,
      documentId,
      dto.feedback,
    );
  }

  // Reject document at current step (no signature, feedback required)
  @Post('documents/:id/reject')
  rejectDocument(
    @Req() req: Request,
    @Param('id') documentId: string,
    @Body() dto: RejectDocumentDto,
  ) {
    return this.rejectionService.rejectDocument(
      req.user!.id,
      documentId,
      dto.feedback,
    );
  }

  // Get rejection details for a document
  @Get('documents/:id/rejection')
  getRejectionDetails(@Param('id') documentId: string) {
    return this.rejectionService.getRejectionDetails(documentId);
  }
}
