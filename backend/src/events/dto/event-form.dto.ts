import { IsNotEmpty, IsString, IsOptional, IsBoolean, IsInt, IsEnum, IsArray, ValidateNested, IsIn } from "class-validator";
import { Type } from "class-transformer";
import { EventFormQuestionType } from "@prisma/client";

export class EventAffiliationOptionDto {
  @IsNotEmpty()
  @IsString()
  id: string;

  @IsNotEmpty()
  @IsString()
  label: string;

  @IsNotEmpty()
  @IsIn(["INTERNAL", "EXTERNAL", "CUSTOM_ACADEMIC"])
  type: "INTERNAL" | "EXTERNAL" | "CUSTOM_ACADEMIC";

  @IsInt()
  order: number;

  @IsOptional()
  @IsBoolean()
  enabled?: boolean;

  @IsOptional()
  @IsString()
  codeLabel?: string;

  @IsOptional()
  @IsString()
  codePlaceholder?: string;

  @IsOptional()
  @IsString()
  codeHelpText?: string;

  @IsOptional()
  @IsArray()
  faculties?: string[];

  @IsOptional()
  @IsArray()
  academicYears?: string[];
}

export class EventFormQuestionDto {
  @IsOptional()
  @IsString()
  id?: string;

  @IsNotEmpty()
  @IsString()
  title: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsEnum(EventFormQuestionType)
  type: EventFormQuestionType;

  @IsOptional()
  @IsArray()
  options?: any[];

  @IsBoolean()
  required: boolean;

  @IsInt()
  order: number;

  @IsOptional()
  @IsBoolean()
  enabled?: boolean;

  @IsOptional()
  @IsBoolean()
  isSystem?: boolean;

  @IsOptional()
  @IsString()
  systemKey?: string;
}

export class UpdateEventFormDto {
  @IsOptional()
  @IsString()
  title?: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsBoolean()
  isPublished?: boolean;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => EventFormQuestionDto)
  questions: EventFormQuestionDto[];

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => EventAffiliationOptionDto)
  affiliationOptions?: EventAffiliationOptionDto[];
}
