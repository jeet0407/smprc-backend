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
  Query,
  UseInterceptors,
  UploadedFile,
  BadRequestException,
  StreamableFile,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { OfficeService } from './office.service';
import { JwtAuthGuard } from '../common/guards/jwt.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { UserRole } from '@prisma/client';
import { UpdateOfficeClubBudgetDto } from './dto/update-office-club-budget.dto';
import { ApprovalService } from '../student/services/approval.service';
import { RejectionService } from '../student/services/rejection.service';
import { QueryService } from '../student/services/query.service';
import { ApproveDocumentDto } from '../student/dto/approve-document.dto';
import { RejectDocumentDto } from '../student/dto/reject-document.dto';
import { QueryDocumentDto } from '../student/dto/query-document.dto';
import type { Request, Response } from 'express';

@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('office')
export class OfficeController {
  constructor(
    private office: OfficeService,
    private approvalService: ApprovalService,
    private rejectionService: RejectionService,
    private queryService: QueryService,
  ) {}

  // Get office user profile
  @Roles(
    UserRole.OFFICE_CLERK,
    UserRole.CHAIRMAN_F_SW,
    UserRole.ASSOCIATE_DEAN_SW,
    UserRole.DEAN_SW,
  )
  @Get('profile')
  getProfile(@Req() req: Express.Request) {
    return this.office.getProfile(req.user!.id);
  }

  // All office roles can view clubs with budget info
  @Roles(
    UserRole.OFFICE_CLERK,
    UserRole.CHAIRMAN_F_SW,
    UserRole.ASSOCIATE_DEAN_SW,
    UserRole.DEAN_SW,
  )
  @Get('clubs')
  getClubs(@Query('limit') limit = '50', @Query('offset') offset = '0') {
    return this.office.getClubsWithBudget(
      Math.min(Number(limit), 100),
      Number(offset),
    );
  }

  // All office roles can view specific club details
  @Roles(
    UserRole.OFFICE_CLERK,
    UserRole.CHAIRMAN_F_SW,
    UserRole.ASSOCIATE_DEAN_SW,
    UserRole.DEAN_SW,
  )
  @Get('clubs/:id')
  getClubDetails(@Param('id') clubId: string) {
    return this.office.getClubDetails(clubId);
  }

  // DEAN_SW and OFFICE_CLERK can update club budgets with different rules
  @Roles(UserRole.DEAN_SW, UserRole.OFFICE_CLERK)
  @Patch('clubs/:id/budget')
  updateClubBudget(
    @Param('id') clubId: string,
    @Body() dto: UpdateOfficeClubBudgetDto,
    @Req() req: Express.Request,
  ) {
    return this.office.updateClubBudget(
      clubId,
      dto,
      req.user!.id,
      req.user!.role,
    );
  }

  @Roles(
    UserRole.OFFICE_CLERK,
    UserRole.CHAIRMAN_F_SW,
    UserRole.ASSOCIATE_DEAN_SW,
    UserRole.DEAN_SW,
  )
  @Get('budget-audits/clubs')
  getClubBudgetAudits(
    @Query('limit') limit = '10',
    @Query('offset') offset = '0',
  ) {
    return this.office.getClubBudgetAudits(
      Math.min(Number(limit), 100),
      Number(offset),
    );
  }

  // Get dashboard stats for office roles
  @Roles(
    UserRole.OFFICE_CLERK,
    UserRole.CHAIRMAN_F_SW,
    UserRole.ASSOCIATE_DEAN_SW,
    UserRole.DEAN_SW,
  )
  @Get('dashboard/stats')
  getDashboardStats() {
    return this.office.getDashboardStats();
  }

  @Roles(
    UserRole.OFFICE_CLERK,
    UserRole.CHAIRMAN_F_SW,
    UserRole.ASSOCIATE_DEAN_SW,
    UserRole.DEAN_SW,
  )
  @Get('dashboard/approved-events')
  getApprovedEvents(@Query('limit') limit = '10', @Query('offset') offset = '0') {
    return this.office.getApprovedProposalEvents(
      Math.min(Number(limit), 100),
      Number(offset),
    );
  }

  // Get recent activities/audits
  @Roles(
    UserRole.OFFICE_CLERK,
    UserRole.CHAIRMAN_F_SW,
    UserRole.ASSOCIATE_DEAN_SW,
    UserRole.DEAN_SW,
  )
  @Get('audits')
  getAudits(@Query('limit') limit = '20', @Query('offset') offset = '0') {
    return this.office.getAudits(Math.min(Number(limit), 100), Number(offset));
  }

  // Get document history (approved/rejected by this user)
  @Roles(
    UserRole.OFFICE_CLERK,
    UserRole.CHAIRMAN_F_SW,
    UserRole.ASSOCIATE_DEAN_SW,
    UserRole.DEAN_SW,
  )
  @Get('documents/history')
  getDocumentHistory(@Req() req: Express.Request) {
    return this.office.getDocumentHistory(req.user!.id, req.user!.role);
  }

  @Roles(
    UserRole.OFFICE_CLERK,
    UserRole.CHAIRMAN_F_SW,
    UserRole.ASSOCIATE_DEAN_SW,
    UserRole.DEAN_SW,
  )
  @Get('documents/in-progress')
  getInProgressDocuments(@Req() req: Express.Request) {
    return this.office.getInProgressDocuments(req.user!.id, req.user!.role);
  }

  // Get documents pending for office review
  @Roles(
    UserRole.OFFICE_CLERK,
    UserRole.CHAIRMAN_F_SW,
    UserRole.ASSOCIATE_DEAN_SW,
    UserRole.DEAN_SW,
  )
  @Get('documents/pending')
  getPendingDocuments(@Req() req: Express.Request) {
    return this.office.getPendingDocuments(req.user!.role);
  }

  // Get single document details (for review)
  @Roles(
    UserRole.OFFICE_CLERK,
    UserRole.CHAIRMAN_F_SW,
    UserRole.ASSOCIATE_DEAN_SW,
    UserRole.DEAN_SW,
  )
  @Get('documents/:id')
  getDocumentDetails(@Req() req: Request, @Param('id') documentId: string) {
    return this.office.getDocumentDetails(
      req.user!.id,
      req.user!.role,
      documentId,
    );
  }

  // Stream document PDF (for review)
  @Roles(
    UserRole.OFFICE_CLERK,
    UserRole.CHAIRMAN_F_SW,
    UserRole.ASSOCIATE_DEAN_SW,
    UserRole.DEAN_SW,
  )
  @Get('documents/:id/pdf')
  async streamDocumentPdf(
    @Req() req: Request,
    @Param('id') documentId: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    const stream = await this.office.streamDocumentPdf(
      req.user!.id,
      req.user!.role,
      documentId,
    );
    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="document-${documentId}.pdf"`,
    });
    return new StreamableFile(stream);
  }

  // Approve document at current step
  @Roles(
    UserRole.OFFICE_CLERK,
    UserRole.CHAIRMAN_F_SW,
    UserRole.ASSOCIATE_DEAN_SW,
    UserRole.DEAN_SW,
  )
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
  @Roles(
    UserRole.OFFICE_CLERK,
    UserRole.CHAIRMAN_F_SW,
    UserRole.ASSOCIATE_DEAN_SW,
    UserRole.DEAN_SW,
  )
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

  @Roles(
    UserRole.OFFICE_CLERK,
    UserRole.CHAIRMAN_F_SW,
    UserRole.ASSOCIATE_DEAN_SW,
    UserRole.DEAN_SW,
  )
  @Post('documents/:id/query')
  raiseQuery(
    @Req() req: Request,
    @Param('id') documentId: string,
    @Body() dto: QueryDocumentDto,
  ) {
    return this.queryService.raiseQuery(req.user!.id, documentId, dto.message);
  }

  @Roles(
    UserRole.OFFICE_CLERK,
    UserRole.CHAIRMAN_F_SW,
    UserRole.ASSOCIATE_DEAN_SW,
    UserRole.DEAN_SW,
  )
  @Patch('documents/:id/queries/:queryId/close')
  closeDocumentQuery(
    @Req() req: Request,
    @Param('id') documentId: string,
    @Param('queryId') queryId: string,
  ) {
    return this.queryService.closeQuery(req.user!.id, documentId, queryId);
  }

  // Upload signature
  @Roles(
    UserRole.OFFICE_CLERK,
    UserRole.CHAIRMAN_F_SW,
    UserRole.ASSOCIATE_DEAN_SW,
    UserRole.DEAN_SW,
  )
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
    @Req() req: Express.Request,
    @UploadedFile() file: Express.Multer.File,
  ) {
    if (!file) {
      throw new BadRequestException('Signature file is required');
    }
    return this.office.uploadSignature(req.user!.id, file);
  }

  // Get signature
  @Roles(
    UserRole.OFFICE_CLERK,
    UserRole.CHAIRMAN_F_SW,
    UserRole.ASSOCIATE_DEAN_SW,
    UserRole.DEAN_SW,
  )
  @Get('signature')
  getSignature(@Req() req: Express.Request) {
    return this.office.getSignature(req.user!.id);
  }
}
