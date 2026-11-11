import { IsOptional, IsBoolean, IsString } from "class-validator";

export class UpdateEventEmailSettingsDto {
  @IsOptional()
  @IsBoolean()
  sendAcceptanceEmail?: boolean;

  @IsOptional()
  @IsBoolean()
  sendRejectionEmail?: boolean;

  @IsOptional()
  @IsBoolean()
  includeQrInAcceptanceEmail?: boolean;

  @IsOptional()
  @IsBoolean()
  sendInvitationEmail?: boolean;

  @IsOptional()
  @IsString()
  acceptanceSubject?: string;

  @IsOptional()
  @IsString()
  acceptanceHtml?: string;

  @IsOptional()
  @IsString()
  acceptanceText?: string;

  @IsOptional()
  @IsString()
  rejectionSubject?: string;

  @IsOptional()
  @IsString()
  rejectionHtml?: string;

  @IsOptional()
  @IsString()
  rejectionText?: string;

  @IsOptional()
  @IsString()
  invitationSubject?: string;

  @IsOptional()
  @IsString()
  invitationHtml?: string;

  @IsOptional()
  @IsString()
  invitationText?: string;

  @IsOptional()
  @IsString()
  accentColor?: string;

  @IsOptional()
  @IsString()
  bannerUrl?: string;
}

export class PreviewEventEmailDto {
  @IsOptional()
  @IsString()
  type?: "acceptance" | "rejection" | "invitation";

  @IsOptional()
  @IsString()
  subject?: string;

  @IsOptional()
  @IsString()
  html?: string;

  @IsOptional()
  @IsString()
  accentColor?: string;
}
