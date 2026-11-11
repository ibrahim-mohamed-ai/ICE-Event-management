export type AudienceOperator = "AND" | "OR";

export type AudienceRuleType =
  | "specificUsers"
  | "level"
  | "subgroup"
  | "role"
  | "memberStatus"
  | "communityMembershipStatus"
  | "emailVerificationStatus"
  | "applicationStatus"
  | "applicationLevel"
  | "externalEmails";

export interface AudienceRule {
  type: AudienceRuleType;
  values: string[];
}

export interface AudienceDefinition {
  include: {
    operator: AudienceOperator;
    rules: AudienceRule[];
  };
  exclude: {
    operator: AudienceOperator;
    rules: AudienceRule[];
  };
}

export const EMAIL_VARIABLES = [
  "user.name",
  "user.username",
  "user.email",
  "user.studentCode",
  "user.phone",
  "user.university",
  "user.faculty",
  "user.academicYear",
  "user.level",
  "user.subgroup",
  "user.role",
  "user.registrationAccountType",
  "application.applicantName",
  "application.email",
  "application.status",
  "application.level",
  "community.name",
  "community.url",
] as const;

export type EmailVariable = (typeof EMAIL_VARIABLES)[number];

export interface EmailRecipientContext {
  user?: {
    name?: string | null;
    username?: string | null;
    email?: string | null;
    studentCode?: string | null;
    phone?: string | null;
    university?: string | null;
    faculty?: string | null;
    academicYear?: string | null;
    level?: string | null;
    subgroup?: string | null;
    role?: string | null;
    registrationAccountType?: string | null;
  };
  application?: {
    applicantName?: string | null;
    email?: string | null;
    status?: string | null;
    level?: string | null;
  };
  community: {
    name: string;
    url: string;
  };
}

export interface ResolvedEmailRecipient {
  email: string;
  normalizedEmail: string;
  displayName: string;
  userId?: string | null;
  applicationId?: string | null;
  sourceType: "USER" | "APPLICATION" | "EXTERNAL";
  sourceId?: string | null;
  context: EmailRecipientContext;
}
