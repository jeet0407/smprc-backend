import { IsNumber, Min } from 'class-validator';

export class UpdateClubBudgetDto {
  @IsNumber()
  @Min(0, { message: 'Allocated budget cannot be negative' })
  allocatedBudget: number;
}
