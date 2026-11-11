import { IsNotEmpty, IsEnum, IsOptional, IsString } from "class-validator";
import { EventSubmissionStatus } from "@prisma/client";

export class ReviewSubmissionDto {
  @IsNotEmpty()
  @IsEnum(EventSubmissionStatus)
  status: EventSubmissionStatus;

  @IsOptional()
  @IsString()
  rejectionReason?: string;
}
