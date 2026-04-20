import {
  Controller,
  Get,
  Post,
  Patch,
  Param,
  Body,
  UseGuards,
  Req,
  Res,
  UseInterceptors,
  UploadedFile,
  BadRequestException,
  StreamableFile,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { JwtAuthGuard } from '../common/guards/jwt.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { UserRole } from '@prisma/client';
import { FacultyService } from './faculty.service';
import { ApprovalService } from '../student/services/approval.service';
import { RejectionService } from '../student/services/rejection.service';
import { QueryService } from '../student/services/query.service';
import { ApproveDocumentDto } from '../student/dto/approve-document.dto';
import { RejectDocumentDto } from '../student/dto/reject-document.dto';
import { QueryDocumentDto } from '../student/dto/query-document.dto';
import type { Request, Response } from 'express';
import { UpdateFacultyLeaveDto } from './dto/update-faculty-leave.dto';

@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.FACULTY, UserRole.SUPER_ADMIN)
@Controller('faculty')
export class FacultyController {
  constructor(
    private facultyService: FacultyService,
    private approvalService: ApprovalService,
    private rejectionService: RejectionService,
    private queryService: QueryService,
  ) {}

  // Get faculty profile
  @Get('profile')
  getProfile(@Req() req: Express.Request) {
    return this.facultyService.getProfile(req.user!.id);
  }

  // Get pending documents for this faculty
  @Get('documents/pending')
  getPendingDocuments(@Req() req: Express.Request) {
    return this.facultyService.getPendingDocuments(req.user!.id);
  }

  // Get document history (approved/rejected by this faculty)
  @Get('documents/history')
  getDocumentHistory(@Req() req: Express.Request) {
    return this.facultyService.getDocumentHistory(req.user!.id);
  }

  @Get('documents/in-progress')
  getInProgressDocuments(@Req() req: Express.Request) {
    return this.facultyService.getInProgressDocuments(req.user!.id);
  }

  // Get dashboard stats
  @Get('dashboard/stats')
  getDashboardStats(@Req() req: Express.Request) {
    return this.facultyService.getDashboardStats(req.user!.id);
  }

  // Upload signature
  @Patch('signature')
  @UseInterceptors(
    FileInterceptor('signature', {
      limits: { fileSize: 1 * 1024 * 1024 }, // 1MB limit to match S3 constants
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
    @Req() req: Express.Request,
    @UploadedFile() file: Express.Multer.File,
  ) {
    if (!file) {
      throw new BadRequestException('Signature file is required');
    }
    return this.facultyService.uploadSignature(req.user!.id, file);
  }

  // Get signature
  @Get('signature')
  getSignature(@Req() req: Express.Request) {
    return this.facultyService.getSignature(req.user!.id);
  }

  @Get('leave')
  getLeaveStatus(@Req() req: Express.Request) {
    return this.facultyService.getLeaveStatus(req.user!.id);
  }

  @Patch('leave')
  updateLeave(@Req() req: Express.Request, @Body() dto: UpdateFacultyLeaveDto) {
    return this.facultyService.updateLeaveStatus(req.user!.id, dto);
  }

  // Get single document details (for review)
  @Get('documents/:id')
  getDocumentDetails(@Req() req: Request, @Param('id') documentId: string) {
    return this.facultyService.getDocumentDetails(req.user!.id, documentId);
  }

  // Stream document PDF (for review)
  @Get('documents/:id/pdf')
  async streamDocumentPdf(
    @Req() req: Request,
    @Param('id') documentId: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    const stream = await this.facultyService.streamDocumentPdf(
      req.user!.id,
      documentId,
    );
    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="document-${documentId}.pdf"`,
    });
    return new StreamableFile(stream);
  }

  // Approve document at current step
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

  // Reject document at current step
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

  @Post('documents/:id/query')
  raiseQuery(
    @Req() req: Request,
    @Param('id') documentId: string,
    @Body() dto: QueryDocumentDto,
  ) {
    return this.queryService.raiseQuery(req.user!.id, documentId, dto.message);
  }

  @Patch('documents/:id/queries/:queryId/close')
  closeDocumentQuery(
    @Req() req: Request,
    @Param('id') documentId: string,
    @Param('queryId') queryId: string,
  ) {
    return this.queryService.closeQuery(req.user!.id, documentId, queryId);
  }
}
