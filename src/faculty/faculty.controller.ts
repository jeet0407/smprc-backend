import {
  Controller,
  Get,
  Patch,
  UseGuards,
  Req,
  UseInterceptors,
  UploadedFile,
  BadRequestException,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { JwtAuthGuard } from '../common/guards/jwt.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { UserRole } from '@prisma/client';
import { FacultyService } from './faculty.service';

@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.FACULTY, UserRole.SUPER_ADMIN)
@Controller('faculty')
export class FacultyController {
  constructor(private facultyService: FacultyService) {}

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
}
