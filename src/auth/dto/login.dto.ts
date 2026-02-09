/* eslint-disable @typescript-eslint/no-unsafe-call */
import { IsEmail, IsEnum, IsString, MinLength } from 'class-validator';

export enum LoginType {
  FACULTY = 'FACULTY',
  STUDENT_HEAD = 'STUDENT_HEAD',
  OFFICE = 'OFFICE',
}

export class LoginDto {
  @IsEmail()
  email: string;

  @IsString()
  @MinLength(6)
  password: string;

  @IsEnum(LoginType)
  loginType: LoginType;
}
