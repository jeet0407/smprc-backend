import {
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Matches,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { Transform, Type } from 'class-transformer';
import { SanitizeHtml } from '../../common/sanitize';

const normalizeNumericInput = (value: unknown): unknown => {
  if (typeof value !== 'string') {
    return value;
  }

  if (value.trim() === '-') {
    return '-';
  }

  const normalized = value.replace(/-/g, '').trim();
  if (!normalized) {
    return value;
  }

  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : value;
};

export class FinancialSupplierItemDto {
  @SanitizeHtml()
  @IsString()
  @IsNotEmpty()
  @MaxLength(35)
  supplierName: string;

  @ValidateIf((_, value) => value === '-')
  @IsString()
  @Matches(/^-$/)
  @ValidateIf((_, value) => value !== '-')
  @IsNumber()
  @Transform(({ value }) => normalizeNumericInput(value))
  @Min(1)
  quantity: number | '-';

  @ValidateIf((_, value) => value === '-')
  @IsString()
  @Matches(/^-$/)
  @ValidateIf((_, value) => value !== '-')
  @IsNumber()
  @Transform(({ value }) => normalizeNumericInput(value))
  @Min(0)
  rateWithGst: number | '-';

  @IsNumber()
  @Transform(({ value }) => normalizeNumericInput(value))
  @Min(0)
  totalAmount: number;

  @SanitizeHtml()
  @IsString()
  @IsOptional()
  @MaxLength(35)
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
  @MaxLength(30)
  tenderId: string;

  @SanitizeHtml()
  @IsString()
  @IsNotEmpty()
  @MaxLength(30)
  tenderRefNo: string;

  @SanitizeHtml()
  @IsString()
  @IsNotEmpty()
  @MaxLength(30)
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
