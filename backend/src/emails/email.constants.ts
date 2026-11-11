export const EMAIL_QUEUE_NAME = "emails";
export const EMAIL_DISPATCH_JOB = "campaign-dispatch";
export const EMAIL_RECIPIENT_JOB = "recipient-send";
export const EMAIL_STALE_RECOVERY_JOB = "stale-recovery";
export const EMAIL_DISPATCH_PREFIX = "email-campaign-dispatch";
export const EMAIL_RECIPIENT_PREFIX = "email-recipient";

export const BUILTIN_EMAIL_LAYOUTS: Record<string, string> = {
  default: "Default Community",
  invitation: "Invitation",
  announcement: "Announcement",
  minimal: "Minimal",
  none: "No Wrapper",
  custom: "Custom",
};

export const DEFAULT_COMMUNITY_NAME = "ICE OUST";
