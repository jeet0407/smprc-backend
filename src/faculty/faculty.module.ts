import { Module } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { FacultyController } from './faculty.controller';
import { FacultyService } from './faculty.service';
import { AuditModule } from '../audit/audit.module';

@Module({
  imports: [AuditModule],
  controllers: [FacultyController],
  providers: [FacultyService, PrismaService],
  exports: [FacultyService],
})
export class FacultyModule {}
