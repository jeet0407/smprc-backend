import {
  IsArray,
  IsBoolean,
  IsString,
  IsUUID,
  ArrayMinSize,
} from 'class-validator';

export class SubmitDocumentDto {
  @IsUUID()
  documentId: string;

  @IsArray()
  @ArrayMinSize(1, { message: 'At least one faculty must be selected' })
  @IsUUID('4', { each: true })
  selectedFacultyIds: string[];

  @IsBoolean()
  needsDirectorSignature: boolean;
}
