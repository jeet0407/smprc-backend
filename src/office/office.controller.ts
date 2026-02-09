import {
  Controller,
  Get,
  Patch,
  Param,
  Body,
  UseGuards,
  Req,
  Query,
} from '@nestjs/common';
import { OfficeService } from './office.service';
import { JwtAuthGuard } from '../common/guards/jwt.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { UserRole } from '@prisma/client';
import { UpdateClubBudgetDto } from '../admin/dto/update-club-budget.dto';

@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('office')
export class OfficeController {
  constructor(private office: OfficeService) {}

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

  // Only DEAN_SW can update club budgets
  @Roles(UserRole.DEAN_SW)
  @Patch('clubs/:id/budget')
  updateClubBudget(
    @Param('id') clubId: string,
    @Body() dto: UpdateClubBudgetDto,
    @Req() req: Express.Request,
  ) {
    return this.office.updateClubBudget(clubId, dto, req.user!.id);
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
}
