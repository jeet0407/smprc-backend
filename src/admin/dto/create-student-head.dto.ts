/* eslint-disable @typescript-eslint/no-unsafe-call */
import { IsEmail, IsString, IsUUID, MinLength } from 'class-validator';

export class CreateStudentHeadDto {
  @IsString()
  @MinLength(4)
  name: string;

  @IsEmail()
  email: string;

  @MinLength(8)
  password: string;

  @IsUUID()
  clubId: string;
}
