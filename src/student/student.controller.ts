import { Controller, Get, UseGuards, Req, Query, Param } from '@nestjs/common';
import { StudentService } from './student.service';
import { JwtAuthGuard } from '../common/guards/jwt.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { UserRole } from '@prisma/client';

@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.STUDENT_HEAD)
@Controller('student')
export class StudentController {
  constructor(private studentService: StudentService) {}

  // Get student profile with club info
  @Get('profile')
  getProfile(@Req() req: Express.Request) {
    return this.studentService.getProfile(req.user!.id);
  }

  // Get club details
  @Get('club')
  getClubDetails(@Req() req: Express.Request) {
    return this.studentService.getClubDetails(req.user!.id);
  }

  // Get all documents created by this student
  @Get('documents')
  getDocuments(@Req() req: Express.Request, @Query('status') status?: string) {
    return this.studentService.getDocuments(req.user!.id, status);
  }

  // Get single document details with flow steps
  @Get('documents/:id')
  getDocumentDetails(
    @Req() req: Express.Request,
    @Param('id') documentId: string,
  ) {
    return this.studentService.getDocumentDetails(req.user!.id, documentId);
  }

  // Get dashboard stats
  @Get('dashboard/stats')
  getDashboardStats(@Req() req: Express.Request) {
    return this.studentService.getDashboardStats(req.user!.id);
  }
}
