import { IsString, IsOptional, IsDateString, IsInt, Min, IsEnum, IsBoolean, ValidateIf, IsObject, MaxLength } from "class-validator";
import { EventStatus, EventAudienceMode, EventSeatingMode, EventSeatOrderingMode, EventSeatAssignmentTiming } from "@prisma/client";

export class UpdateEventDto {
  @IsOptional()
  @IsString()
  title?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  category?: string;

  @IsOptional()
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsString()
  description?: string | null;

  @IsOptional()
  @IsString()
  location?: string;

  @IsOptional()
  @IsDateString()
  startDate?: string;

  @IsOptional()
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsDateString()
  endDate?: string | null;

  @IsOptional()
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsDateString()
  registrationOpenAt?: string | null;

  @IsOptional()
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsDateString()
  registrationCloseAt?: string | null;

  @IsOptional()
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsInt()
  @Min(0)
  capacity?: number | null;

  @IsOptional()
  @IsEnum(EventAudienceMode)
  audienceMode?: EventAudienceMode;

  @IsOptional()
  @IsBoolean()
  registrationFormEnabled?: boolean;

  @IsOptional()
  @IsBoolean()
  autoApproveUniversityStudents?: boolean;

  @IsOptional()
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsInt()
  @Min(0)
  universityCapacity?: number | null;

  @IsOptional()
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsInt()
  @Min(0)
  externalCapacity?: number | null;

  @IsOptional()
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsString()
  venueTemplateId?: string | null;

  @IsOptional()
  @IsEnum(EventSeatingMode)
  seatingMode?: EventSeatingMode;

  @IsOptional()
  @ValidateIf((_, v) => v !== null && v !== undefined && v !== "")
  @IsEnum(EventSeatOrderingMode)
  seatOrderingMode?: EventSeatOrderingMode;

  @IsOptional()
  @IsEnum(EventSeatAssignmentTiming)
  seatAssignmentTiming?: EventSeatAssignmentTiming;

  @IsOptional()
  genderSeatingConfig?: any;

  @IsOptional()
  @IsObject()
  themeConfig?: Record<string, unknown> | null;

  @IsOptional()
  @IsBoolean()
  showCountdownOnWebsite?: boolean;

  @IsOptional()
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsString()
  coverImage?: string | null;
}

