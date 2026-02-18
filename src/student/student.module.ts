import { Module } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { StudentController } from './student.controller';
import { StudentService } from './student.service';
import { AuditModule } from '../audit/audit.module';
import { S3Module } from '../s3/s3.module';

@Module({
  imports: [AuditModule, S3Module],
  controllers: [StudentController],
  providers: [StudentService, PrismaService],
  exports: [StudentService],
})
export class StudentModule {}
