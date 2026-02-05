import { Module } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { StudentController } from './student.controller';
import { StudentService } from './student.service';
import { AuditModule } from '../audit/audit.module';

@Module({
  imports: [AuditModule],
  controllers: [StudentController],
  providers: [StudentService, PrismaService],
  exports: [StudentService],
})
export class StudentModule {}
