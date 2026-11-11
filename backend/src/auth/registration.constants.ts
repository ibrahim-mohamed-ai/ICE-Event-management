export const REGISTRATION_ACCOUNT_TYPES = ["Student", "Coach", "Supervisor"] as const;
export type RegistrationAccountType = (typeof REGISTRATION_ACCOUNT_TYPES)[number];

export const ACADEMIC_YEARS = ["First Year", "Second Year", "Third Year", "Fourth Year", "Fifth Year", "Sixth Year"] as const;
export type AcademicYear = (typeof ACADEMIC_YEARS)[number];

export const T_SHIRT_US_SIZES = ["XS", "S", "M", "L", "XL", "2XL", "3XL"] as const;
export type TShirtSizeUS = (typeof T_SHIRT_US_SIZES)[number];

export const T_SHIRT_EU_SIZES = ["XS", "S", "M", "L", "XL", "2XL", "3XL"] as const;
export type TShirtSizeEU = (typeof T_SHIRT_EU_SIZES)[number];

export const LEGACY_T_SHIRT_EU_SIZES = ["42", "44", "46", "48", "50", "52", "54", "56", "58"] as const;
export type LegacyTShirtSizeEU = (typeof LEGACY_T_SHIRT_EU_SIZES)[number];

export function matchesConfiguredEmailDomain(email: string, configuredDomain: string | null | undefined): boolean {
  if (!configuredDomain) return false;
  const atIndex = email.lastIndexOf("@");
  if (atIndex <= 0 || atIndex === email.length - 1) return false;
  const domain = email.slice(atIndex + 1).trim().toLowerCase();
  return domain === configuredDomain.trim().toLowerCase().replace(/^@+/, "");
}

export const REGISTRATION_UNIVERSITY_SETTING = "registration_university";
export const REGISTRATION_EMAIL_DOMAIN_SETTING = "registration_email_domain";
export const REGISTRATION_FACULTIES_SETTING = "registration_faculties";
export const REGISTRATION_FACULTIES_CONFIG_SETTING = "registration_faculties_config";
export const REGISTRATION_ACADEMIC_LEVELS_CONFIG_SETTING = "registration_academic_levels_config";

export interface FacultyConfig {
  name: string;
  code: string; // e.g. "2" for CS, "1" for Pharmacy
  isActive: boolean;
}

export interface AcademicLevelConfig {
  name: string; // e.g. "First Year"
  code: string; // e.g. "25"
  isActive: boolean;
  order: number;
}

export interface RegistrationConfig {
  universityName: string | null;
  allowedEmailDomain: string | null;
  faculties: string[];
  allFaculties: FacultyConfig[];
  activeAcademicLevels: string[];
  allAcademicLevels: AcademicLevelConfig[];
}

export function resolveStudentIdPrefix(
  faculty: string | null | undefined,
  academicYear: string | null | undefined,
  facultyConfigs: FacultyConfig[] = [],
  levelConfigs: AcademicLevelConfig[] = [],
): string | null {
  if (!faculty || !academicYear) return null;
  const f = facultyConfigs.find(
    (cfg) => cfg.isActive && cfg.name.trim().toLowerCase() === faculty.trim().toLowerCase(),
  );
  const l = levelConfigs.find(
    (cfg) => cfg.isActive && cfg.name.trim().toLowerCase() === academicYear.trim().toLowerCase(),
  );
  if (f?.code && l?.code) {
    return `${f.code.trim()}${l.code.trim()}`;
  }
  return null;
}

export function validateStudentIdFormat(
  studentId: string,
  expectedPrefix: string | null,
): { valid: boolean; error?: string } {
  const normalized = studentId.trim();
  if (!normalized) {
    return { valid: false, error: "Student ID cannot be empty." };
  }
  // Enforce standard student ID characters (alphanumeric, 4 to 20 chars)
  if (!/^[a-zA-Z0-9]{4,20}$/.test(normalized)) {
    return { valid: false, error: "Student ID must be between 4 and 20 alphanumeric characters." };
  }
  if (!expectedPrefix || !/^\d{3}$/.test(expectedPrefix)) {
    return {
      valid: false,
      error: "The selected faculty and academic level do not have a valid active Student ID prefix configured.",
    };
  }
  if (!normalized.startsWith(expectedPrefix)) {
    return {
      valid: false,
      error: `Student ID "${normalized}" does not start with the required prefix "${expectedPrefix}".`,
    };
  }
  return { valid: true };
}

