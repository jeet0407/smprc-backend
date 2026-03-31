import { IsBoolean } from 'class-validator';

export class UpdateFacultyLeaveDto {
  @IsBoolean()
  isOnLeave: boolean;
}
