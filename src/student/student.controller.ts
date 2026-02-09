import { Controller, Get, UseGuards, Req, Query, Param } from '@nestjs/common';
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
}
