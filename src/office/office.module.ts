import { Module } from '@nestjs/common';
import { OfficeController } from './office.controller';
import { OfficeService } from './office.service';
import { AuditModule } from '../audit/audit.module';
import { S3Module } from '../s3/s3.module';
import { StudentModule } from '../student/student.module';

@Module({
  imports: [AuditModule, S3Module, StudentModule],
  controllers: [OfficeController],
  providers: [OfficeService],
  exports: [OfficeService],
})
export class OfficeModule {}
