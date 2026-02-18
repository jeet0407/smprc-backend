import {
  Controller,
  Get,
  UseGuards,
  Req,
  Query,
  Param,
  Patch,
  UseInterceptors,
  UploadedFile,
  BadRequestException,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { StudentService } from './student.service';
import { JwtAuthGuard } from '../common/guards/jwt.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { UserRole, DocumentStatus } from '@prisma/client';
import type { Request } from 'express';

@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.STUDENT_HEAD)
@Controller('student')
export class StudentController {
  constructor(private readonly studentService: StudentService) {}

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
        if (!file.mimetype.match(/^image\/(png|jpeg|jpg|webp)$/)) {
          cb(
            new BadRequestException(
              'Only PNG, JPG, JPEG, and WEBP images are allowed',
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
}
