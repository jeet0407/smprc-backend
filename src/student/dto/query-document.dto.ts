import { IsNotEmpty, IsString, MinLength } from 'class-validator';

export class QueryDocumentDto {
  @IsNotEmpty({ message: 'Query message is required' })
  @IsString()
  @MinLength(10, { message: 'Query message must be at least 10 characters long' })
  message: string;
}
