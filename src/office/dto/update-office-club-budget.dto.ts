import {
  IsNumber,
  IsOptional,
  IsString,
  Min,
  ValidateIf,
} from 'class-validator';

export class UpdateOfficeClubBudgetDto {
  @IsOptional()
  @IsNumber()
  @Min(0, { message: 'Sponsor budget cannot be negative' })
  sponsorBudget?: number;

  @IsOptional()
  @IsNumber()
  @Min(0, { message: 'Allocated budget cannot be negative' })
  allocatedBudget?: number;

  @IsOptional()
  @IsNumber()
  @Min(0, { message: 'Allocated spent cannot be negative' })
  allocatedSpent?: number;

  @ValidateIf((dto: UpdateOfficeClubBudgetDto) => dto.remark !== undefined)
  @IsString()
  remark?: string;
}
