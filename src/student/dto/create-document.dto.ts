import {
  IsString,
  IsNotEmpty,
  IsNumber,
  IsArray,
  ValidateNested,
  IsBoolean,
  Min,
  ArrayMinSize,
  registerDecorator,
  ValidationOptions,
} from 'class-validator';
import { Type } from 'class-transformer';

// Custom validator to check if date is at least 15 days in the future
function IsAtLeast15DaysInFuture(validationOptions?: ValidationOptions) {
  return function (object: object, propertyName: string) {
    registerDecorator({
      name: 'isAtLeast15DaysInFuture',
      target: object.constructor,
      propertyName: propertyName,
      options: validationOptions,
      validator: {
        validate(value: any) {
          if (typeof value !== 'string') return false;
          
          const selectedDate = new Date(value + 'T00:00:00');
          const today = new Date();
          today.setHours(0, 0, 0, 0);
          
          const minDate = new Date(today);
          minDate.setDate(minDate.getDate() + 15);
          
          return selectedDate >= minDate;
        },
        defaultMessage() {
          return 'Event date must be at least 15 days from today';
        },
      },
    });
  };
}

export class FacultySignatureDto {
  @IsString()
  @IsNotEmpty()
  facultyId: string;

  @IsString()
  @IsNotEmpty()
  designation: string;

  @IsString()
  @IsNotEmpty()
  mobileNumber: string;
}

export class FinancialItemDto {
  @IsString()
  @IsNotEmpty()
  description: string;

  @IsNumber()
  @Min(0)
  amount: number;
}

export class StudentSignatureDto {
  @IsString()
  @IsNotEmpty()
  name: string;

  @IsString()
  @IsNotEmpty()
  rollNo: string;

  @IsString()
  @IsNotEmpty()
  branch: string;

  @IsString()
  @IsNotEmpty()
  mobileNo: string;
}

export class OfficeUseDto {
  @IsNumber()
  @Min(0)
  proposedFromSponsor: number;

  @IsNumber()
  @Min(0)
  proposedFromAllocated: number;
}

export class CreateDocumentDto {
  @IsString()
  @IsNotEmpty()
  documentNumber: string;

  @IsString()
  @IsNotEmpty()
  chapterCode: string;

  @IsString()
  @IsNotEmpty()
  subject: string;

  @IsString()
  @IsNotEmpty()
  scheduleDate: string;

  @IsString()
  @IsNotEmpty()
  @IsAtLeast15DaysInFuture({
    message: 'Event date must be at least 15 days from today',
  })
  scheduleDateRaw: string;

  @IsString()
  @IsNotEmpty()
  eventVenue: string;
  @IsString()
  @IsNotEmpty()
  eventTitle: string;

  @IsString()
  @IsNotEmpty()
  eventCategory: string;

  @IsString()
  @IsNotEmpty()
  briefDescription: string;

  @IsString()
  @IsNotEmpty()
  objectives: string;

  @IsString()
  @IsNotEmpty()
  targetAudience: string;

  @IsNumber()
  @Min(0)
  expectedParticipants: number;

  @IsString()
  @IsNotEmpty()
  judges: string;

  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => FinancialItemDto)
  financialItems: FinancialItemDto[];

  @ValidateNested()
  @Type(() => StudentSignatureDto)
  studentSignature: StudentSignatureDto;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => FacultySignatureDto)
  facultySignatures: FacultySignatureDto[];

  @ValidateNested()
  @Type(() => OfficeUseDto)
  officeUse: OfficeUseDto;

  @IsBoolean()
  needsDirectorSignature: boolean;
}
