import { IsString, IsNotEmpty, MinLength } from 'class-validator';

export class RejectDocumentDto {
  @IsNotEmpty({ message: 'Rejection feedback is required' })
  @IsString()
  @MinLength(10, { message: 'Feedback must be at least 10 characters long' })
  feedback: string;
}
