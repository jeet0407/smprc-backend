/* eslint-disable @typescript-eslint/no-unsafe-call */
import { IsEmail, IsString, MinLength } from 'class-validator';

export class CreateFacultyDto {
  @IsString()
  @MinLength(4)
  name: string;

  @IsEmail()
  email: string;

  // @MinLength(8)
  // password: string;
}
