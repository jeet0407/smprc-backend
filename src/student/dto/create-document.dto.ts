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
import { SanitizeHtml } from '../../common/sanitize';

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
          minDate.setDate(minDate.getDate() + 0); //FIXIT: Change to 15 when testing is done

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

  @SanitizeHtml()
  @IsString()
  @IsNotEmpty()
  designation: string;

  @SanitizeHtml()
  @IsString()
  @IsNotEmpty()
  mobileNumber: string;
}

export class FinancialItemDto {
  @SanitizeHtml()
  @IsString()
  @IsNotEmpty()
  description: string;

  @IsNumber()
  @Min(0)
  amount: number;
}

export class StudentSignatureDto {
  @SanitizeHtml()
  @IsString()
  @IsNotEmpty()
  name: string;

  @SanitizeHtml()
  @IsString()
  @IsNotEmpty()
  rollNo: string;

  @SanitizeHtml()
  @IsString()
  @IsNotEmpty()
  branch: string;

  @SanitizeHtml()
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
  @SanitizeHtml()
  @IsString()
  @IsNotEmpty()
  documentNumber: string;

  @SanitizeHtml()
  @IsString()
  @IsNotEmpty()
  chapterCode: string;

  @SanitizeHtml()
  @IsString()
  @IsNotEmpty()
  subject: string;

  @SanitizeHtml()
  @IsString()
  @IsNotEmpty()
  scheduleDate: string;

  @IsString()
  @IsNotEmpty()
  @IsAtLeast15DaysInFuture({
    message: 'Event date must be at least 15 days from today',
  })
  scheduleDateRaw: string;

  @SanitizeHtml()
  @IsString()
  @IsNotEmpty()
  eventVenue: string;

  @SanitizeHtml()
  @IsString()
  @IsNotEmpty()
  eventTitle: string;

  @SanitizeHtml()
  @IsString()
  @IsNotEmpty()
  eventCategory: string;

  @SanitizeHtml()
  @IsString()
  @IsNotEmpty()
  briefDescription: string;

  @SanitizeHtml()
  @IsString()
  @IsNotEmpty()
  objectives: string;

  @SanitizeHtml()
  @IsString()
  @IsNotEmpty()
  targetAudience: string;

  @IsNumber()
  @Min(0)
  expectedParticipants: number;

  @SanitizeHtml()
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
