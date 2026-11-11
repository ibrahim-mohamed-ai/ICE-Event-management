import { IsNotEmpty, IsString, IsEmail, IsArray, ValidateNested, IsOptional, MaxLength } from "class-validator";
import { Type } from "class-transformer";

export class FormAnswerSubmissionDto {
  @IsNotEmpty()
  @IsString()
  questionId: string;

  @IsNotEmpty()
  answer: any;
}

export class SubmitEventFormDto {
  @IsOptional()
  @IsString()
  studentId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  customCode?: string;

  @IsNotEmpty()
  @IsString()
  fullName: string;

  @IsNotEmpty()
  @IsEmail()
  email: string;

  @IsOptional()
  @IsString()
  phone?: string;

  @IsOptional()
  @IsString()
  affiliation?: string;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  institution?: string;

  @IsOptional()
  @IsString()
  nationalId?: string;

  @IsOptional()
  @IsString()
  idCardStorageKey?: string;

  @IsOptional()
  @IsString()
  gender?: string;

  @IsOptional()
  @IsString()
  faculty?: string;

  @IsOptional()
  @IsString()
  academicYear?: string;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => FormAnswerSubmissionDto)
  answers?: FormAnswerSubmissionDto[];
}
