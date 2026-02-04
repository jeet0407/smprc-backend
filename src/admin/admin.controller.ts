import {
  Controller,
  Post,
  Body,
  UseGuards,
  Req,
  Get,
  Query,
  Patch,
  Param,
} from '@nestjs/common';
import { AdminService } from './admin.service';
import { JwtAuthGuard } from '../common/guards/jwt.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { CreateFacultyDto } from './dto/create-faculty.dto';
import { CreateClubDto } from './dto/create-club.dto';
import { UserRole } from '@prisma/client';

@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.SUPER_ADMIN)
@Controller('admin')
export class AdminController {
  constructor(private admin: AdminService) {}

  @Post('clubs')
  createClub(@Body() dto: CreateClubDto, @Req() req: Express.Request) {
    return this.admin.createClub(
      dto.name,
      dto.email,
      // dto.password,
      req.user!.id,
    );
  }

  @Get('clubs')
  getClubs(@Query('limit') limit = '10', @Query('offset') offset = '0') {
    return this.admin.getClubs(Math.min(Number(limit), 100), Number(offset));
  }

  @Post('faculty')
  createFaculty(@Body() dto: CreateFacultyDto, @Req() req: Express.Request) {
    return this.admin.createFaculty(
      dto.name,
      dto.email,
      // dto.password,
      req.user!.id,
    );
  }

  @Get('faculty')
  getFaculty(@Query('limit') limit = '10', @Query('offset') offset = '0') {
    return this.admin.getFaculty(Math.min(Number(limit), 100), Number(offset));
  }

  @Get('student-heads')
  getStudentHeads(@Query('limit') limit = '10', @Query('offset') offset = '0') {
    return this.admin.getStudentHeads(
      Math.min(Number(limit), 100),
      Number(offset),
    );
  }

  @Get('audits')
  getAudits(@Query('limit') limit = '20', @Query('offset') offset = '0') {
    return this.admin.getAudits(Math.min(Number(limit), 100), Number(offset));
  }

  @Patch('clubs/:id/activate')
  activateClub(@Param('id') clubId: string, @Req() req: Express.Request) {
    return this.admin.activateClub(clubId, req.user!.id);
  }

  @Patch('clubs/:id/deactivate')
  deactivateClub(@Param('id') clubId: string, @Req() req: Express.Request) {
    return this.admin.deactivateClub(clubId, req.user!.id);
  }

  @Patch('faculty/:id/activate')
  activateFaculty(@Param('id') facultyId: string, @Req() req: Express.Request) {
    return this.admin.activateFaculty(facultyId, req.user!.id);
  }

  @Patch('faculty/:id/deactivate')
  deactivateFaculty(
    @Param('id') facultyId: string,
    @Req() req: Express.Request,
  ) {
    return this.admin.deactivateFaculty(facultyId, req.user!.id);
  }
}
