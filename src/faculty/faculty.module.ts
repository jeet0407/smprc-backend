import { Module } from '@nestjs/common';
import { FacultyController } from './faculty.controller';
import { FacultyService } from './faculty.service';
import { AuditModule } from '../audit/audit.module';
import { S3Module } from '../s3/s3.module';
import { StudentModule } from '../student/student.module';

@Module({
  imports: [AuditModule, S3Module, StudentModule],
  controllers: [FacultyController],
  providers: [FacultyService],
  exports: [FacultyService],
})
export class FacultyModule {}
