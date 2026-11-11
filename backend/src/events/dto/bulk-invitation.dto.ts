import { IsOptional, IsArray, IsString } from "class-validator";

export class BulkInvitationAudienceDto {
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  userIds?: string[];

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  levelIds?: string[];

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  subgroupIds?: string[];

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  roleIds?: string[];

  @IsOptional()
  @IsString()
  customSubject?: string;

  @IsOptional()
  @IsString()
  customHtml?: string;
}
