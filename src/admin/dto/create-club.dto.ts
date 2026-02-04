import { IsEmail, IsString, MinLength } from 'class-validator';

export class CreateClubDto {
  @IsString()
  @MinLength(2)
  name: string;

  @IsEmail()
  email: string;

  // @MinLength(8)
  // password: string; //this is for user created for club
}
