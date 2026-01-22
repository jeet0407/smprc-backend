import {
  Controller,
  Post,
  Body,
  UseGuards,
  Req,
  Get,
  Query,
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
      dto.password,
      req.user!.id,
    );
  }

  @Get('clubs')
  getClubs() {
    return this.admin.getClubs();
  }

  @Post('faculty')
  createFaculty(@Body() dto: CreateFacultyDto, @Req() req: Express.Request) {
    return this.admin.createFaculty(
      dto.name,
      dto.email,
      dto.password,
      req.user!.id,
    );
  }

  @Get('audits')
  getAudits(@Query('limit') limit = '20', @Query('offset') offset = '0') {
    return this.admin.getAudits(Math.min(Number(limit), 100), Number(offset));
  }
}
