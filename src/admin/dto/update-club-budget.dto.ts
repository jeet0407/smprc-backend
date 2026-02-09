import { IsNumber, IsOptional, Min } from 'class-validator';

export class UpdateClubBudgetDto {
  @IsOptional()
  @IsNumber()
  @Min(0)
  sponsorBudget?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  allocatedBudget?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  totalSpent?: number;
}
