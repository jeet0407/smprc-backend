import { Module } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { FacultyController } from './faculty.controller';
import { FacultyService } from './faculty.service';
import { AuditModule } from '../audit/audit.module';
import { S3Module } from '../s3/s3.module';

@Module({
  imports: [AuditModule, S3Module],
  controllers: [FacultyController],
  providers: [FacultyService, PrismaService],
  exports: [FacultyService],
})
export class FacultyModule {}
