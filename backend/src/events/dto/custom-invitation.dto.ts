import { IsNotEmpty, IsEnum, IsOptional, IsString, IsEmail, IsIn } from "class-validator";
import { EventAttendeeType } from "@prisma/client";

export class CreateCustomInvitationDto {
  @IsNotEmpty()
  @IsEnum(EventAttendeeType)
  attendeeType: EventAttendeeType;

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
  studentId?: string;

  @IsOptional()
  @IsIn(["MALE", "FEMALE", "Male", "Female"])
  gender?: string;

  @IsOptional()
  @IsString()
  institution?: string;
}
