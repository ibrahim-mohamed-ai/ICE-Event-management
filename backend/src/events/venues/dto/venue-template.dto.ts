import { IsNotEmpty, IsString, IsOptional, IsBoolean, IsInt, Min, IsObject } from "class-validator";
import { VenueLayoutData } from "../venue-seating.helper";

export class CreateVenueTemplateDto {
  @IsNotEmpty()
  @IsString()
  name: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsBoolean()
  hasSeatLayout?: boolean;

  @IsOptional()
  @IsInt()
  @Min(1)
  partitionCount?: number;

  @IsOptional()
  @IsObject()
  layoutData?: VenueLayoutData;

  @IsOptional()
  @IsString()
  notes?: string;
}

export class UpdateVenueTemplateDto {
  @IsOptional()
  @IsString()
  name?: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsBoolean()
  hasSeatLayout?: boolean;

  @IsOptional()
  @IsInt()
  @Min(1)
  partitionCount?: number;

  @IsOptional()
  @IsObject()
  layoutData?: VenueLayoutData;

  @IsOptional()
  @IsString()
  notes?: string;
}

export class PreviewVenueLayoutDto {
  @IsNotEmpty()
  @IsObject()
  layoutData: VenueLayoutData;
}
