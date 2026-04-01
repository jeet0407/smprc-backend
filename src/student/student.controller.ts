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
import { CreateFinancialDocumentDto } from './dto/create-financial-document.dto';
import { SubmitDocumentDto } from './dto/submit-document.dto';
import { ApproveDocumentDto } from './dto/approve-document.dto';
import { RejectDocumentDto } from './dto/reject-document.dto';
import { DocumentSubmissionService } from './services/document-submission.service';
import { ApprovalService } from './services/approval.service';
import { RejectionService } from './services/rejection.service';
import { QueryService } from './services/query.service';
import type { Request, Response } from 'express';
import { Readable } from 'stream';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { PDF_ALLOWED_TYPES, PDF_MAX_SIZE } from '../s3/file.constants';

@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.STUDENT_HEAD)
@Controller('student')
export class StudentController {
  constructor(
    private readonly studentService: StudentService,
    private readonly documentSubmission: DocumentSubmissionService,
    private readonly approvalService: ApprovalService,
    private readonly rejectionService: RejectionService,
    private readonly queryService: QueryService,
  ) {}

  private async parseFinancialPayload(
    rawPayload: unknown,
  ): Promise<CreateFinancialDocumentDto> {
    if (typeof rawPayload !== 'string') {
      throw new BadRequestException('Financial payload is required');
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(rawPayload);
    } catch {
      throw new BadRequestException('Invalid financial payload JSON');
    }

    const dto = plainToInstance(CreateFinancialDocumentDto, parsed);
    const errors = await validate(dto);

    if (errors.length > 0) {
      const constraints = errors
        .flatMap((error) => Object.values(error.constraints || {}))
        .filter(Boolean);
      throw new BadRequestException(
        constraints[0] || 'Invalid financial document payload',
      );
    }

    return dto;
  }

  private static readonly financialBillsUploadOptions = {
    limits: { fileSize: PDF_MAX_SIZE },
    fileFilter: (
      req: Request,
      file: Express.Multer.File,
      cb: (error: Error | null, acceptFile: boolean) => void,
    ) => {
      if (!PDF_ALLOWED_TYPES.includes(file.mimetype)) {
        cb(new BadRequestException('Only PDF bills are allowed'), false);
      } else {
        cb(null, true);
      }
    },
  };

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

  @Get('financial/proposals')
  getEligibleFinancialProposals(@Req() req: Request) {
    return this.studentService.getEligibleFinancialProposals(req.user!.id);
  }

  @Post('financial/preview')
  @UseInterceptors(
    FileInterceptor('billsPdf', StudentController.financialBillsUploadOptions),
  )
  async previewFinancialDocument(
    @Req() req: Request,
    @Body('payload') payload: string,
    @UploadedFile() billsPdf: Express.Multer.File,
    @Res({ passthrough: true }) res: Response,
  ) {
    const dto = await this.parseFinancialPayload(payload);
    const pdfBuffer = await this.studentService.generateFinancialDocumentPdf(
      req.user!.id,
      dto,
      billsPdf,
    );
    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': 'inline; filename="financial-preview.pdf"',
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

  @Post('financial/documents')
  @UseInterceptors(
    FileInterceptor('billsPdf', StudentController.financialBillsUploadOptions),
  )
  async createFinancialDocument(
    @Req() req: Request,
    @Body('payload') payload: string,
    @UploadedFile() billsPdf: Express.Multer.File,
  ) {
    const dto = await this.parseFinancialPayload(payload);
    return this.studentService.createFinancialDocument(
      req.user!.id,
      dto,
      billsPdf,
    );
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

  @Patch('financial/documents/:id')
  @UseInterceptors(
    FileInterceptor('billsPdf', StudentController.financialBillsUploadOptions),
  )
  async updateFinancialDraftDocument(
    @Req() req: Request,
    @Param('id') documentId: string,
    @Body('payload') payload: string,
    @UploadedFile() billsPdf: Express.Multer.File,
  ) {
    const dto = await this.parseFinancialPayload(payload);
    return this.studentService.updateFinancialDocument(
      req.user!.id,
      documentId,
      dto,
      billsPdf,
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

  @Patch('documents/:id/queries/:queryId/close')
  closeDocumentQuery(
    @Req() req: Request,
    @Param('id') documentId: string,
    @Param('queryId') queryId: string,
  ) {
    return this.queryService.closeQuery(req.user!.id, documentId, queryId);
  }

  // Get rejection details for a document
  @Get('documents/:id/rejection')
  getRejectionDetails(@Param('id') documentId: string) {
    return this.rejectionService.getRejectionDetails(documentId);
  }
}
