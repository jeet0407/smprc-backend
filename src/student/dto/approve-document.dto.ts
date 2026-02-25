import { IsString, IsOptional, MinLength } from 'class-validator';

export class ApproveDocumentDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  feedback?: string;
}
