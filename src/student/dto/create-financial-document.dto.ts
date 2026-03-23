import {
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Min,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { SanitizeHtml } from '../../common/sanitize';

export class FinancialSupplierItemDto {
  @SanitizeHtml()
  @IsString()
  @IsNotEmpty()
  supplierName: string;

  @IsNumber()
  @Min(1)
  quantity: number;

  @IsNumber()
  @Min(0)
  rateWithGst: number;

  @IsNumber()
  @Min(0)
  totalAmount: number;

  @SanitizeHtml()
  @IsString()
  @IsOptional()
  remarks?: string;
}

export class FinancialFacultySignatureDto {
  @IsString()
  @IsNotEmpty()
  facultyId: string;

  @SanitizeHtml()
  @IsString()
  @IsNotEmpty()
  designation: string;

  @SanitizeHtml()
  @IsString()
  @IsNotEmpty()
  mobileNumber: string;
}

export class FinancialStudentSignatureDto {
  @SanitizeHtml()
  @IsString()
  @IsNotEmpty()
  name: string;

  @SanitizeHtml()
  @IsString()
  @IsNotEmpty()
  rollNo: string;

  @SanitizeHtml()
  @IsString()
  @IsNotEmpty()
  branch: string;

  @SanitizeHtml()
  @IsString()
  @IsNotEmpty()
  mobileNo: string;
}

export class CreateFinancialDocumentDto {
  @IsOptional()
  @IsUUID()
  documentId?: string;

  @IsUUID()
  proposalId: string;

  @SanitizeHtml()
  @IsString()
  @IsNotEmpty()
  tenderId: string;

  @SanitizeHtml()
  @IsString()
  @IsNotEmpty()
  tenderRefNo: string;

  @SanitizeHtml()
  @IsString()
  @IsNotEmpty()
  modeOfProcurement: string;

  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => FinancialSupplierItemDto)
  supplierItems: FinancialSupplierItemDto[];

  @IsOptional()
  @ValidateNested()
  @Type(() => FinancialStudentSignatureDto)
  studentSignature?: FinancialStudentSignatureDto;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => FinancialFacultySignatureDto)
  facultySignatures?: FinancialFacultySignatureDto[];

  @IsOptional()
  @IsBoolean()
  needsDirectorSignature?: boolean;
}
