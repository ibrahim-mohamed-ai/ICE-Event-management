import { BadRequestException, Injectable } from "@nestjs/common";
import { PrismaService } from "../database/prisma.service";
import {
  RegistrationConfig,
  FacultyConfig,
  AcademicLevelConfig,
  REGISTRATION_EMAIL_DOMAIN_SETTING,
  REGISTRATION_FACULTIES_SETTING,
  REGISTRATION_UNIVERSITY_SETTING,
  REGISTRATION_FACULTIES_CONFIG_SETTING,
  REGISTRATION_ACADEMIC_LEVELS_CONFIG_SETTING,
} from "../auth/registration.constants";

export const ATTENDANCE_POINTS_SETTING = "attendance_points_per_session";
export const DEFAULT_ATTENDANCE_POINTS_PER_SESSION = 1;

export const THEME_SECRETS_OF_CP_ENABLED_SETTING = "theme_secrets_of_cp_enabled";
export const THEME_DEFAULT_SITE_THEME_SETTING = "theme_default_site_theme";
export const THEME_FORCE_DEFAULT_THEME_SETTING = "theme_force_default_theme";

export const SCORING_RULES_SHEET_SETTING = "scoring_rules_sheet";
export const SCORING_RULES_CONTEST_SETTING = "scoring_rules_contest";

import {
  ActivityScoringConfig,
  ScoringRulesSettings,
  DEFAULT_SHEET_SCORING_CONFIG,
  DEFAULT_CONTEST_SCORING_CONFIG,
  validateScoringConfig,
  normalizeScoringConfig,
  calculateRowPoints,
} from "../activities/scoring/scoring-rules";
import { UpdateScoringRulesDto, PreviewScoringDto } from "./dto/scoring-rules.dto";

const DOMAIN_RE = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i;

export const DEFAULT_UNIVERSITY_NAME = "Obour University for Science and Technology";

function normalizeUniversityName(value: unknown): string {
  const name = typeof value === "string" ? value.trim() : "";
  if (!name) return DEFAULT_UNIVERSITY_NAME;
  const compact = name.toLowerCase().replace(/[^a-z]/g, "");
  // Correct the known misspelled organization name while preserving custom universities.
  if (compact.includes("obour") && (compact.includes("yniversty") || compact.includes("universty") || compact.includes("scince"))) {
    return DEFAULT_UNIVERSITY_NAME;
  }
  return name;
}

function parseStoredSetting(value: string | null | undefined): any {
  if (value === null || value === undefined) return undefined;
  try {
    return JSON.parse(value);
  } catch {
    return value;
  }
}

const CANONICAL_ALIASES: Record<string, string> = {
  openApplications: "applications_open",
  applications_open: "openApplications",
  requireInterview: "require_interview",
  require_interview: "requireInterview",
  pointsEasy: "points_per_easy",
  points_per_easy: "pointsEasy",
  pointsMedium: "points_per_medium",
  points_per_medium: "pointsMedium",
  pointsHard: "points_per_hard",
  points_per_hard: "pointsHard",
  autoMarkAbsent: "auto_mark_absent",
  auto_mark_absent: "autoMarkAbsent",
  enableSecretsOfCpTheme: THEME_SECRETS_OF_CP_ENABLED_SETTING,
  [THEME_SECRETS_OF_CP_ENABLED_SETTING]: "enableSecretsOfCpTheme",
  defaultSiteTheme: THEME_DEFAULT_SITE_THEME_SETTING,
  [THEME_DEFAULT_SITE_THEME_SETTING]: "defaultSiteTheme",
  forceDefaultTheme: THEME_FORCE_DEFAULT_THEME_SETTING,
  [THEME_FORCE_DEFAULT_THEME_SETTING]: "forceDefaultTheme",
};

@Injectable()
export class SettingsService {
  constructor(private readonly prisma: PrismaService) {}

  async getSettings() {
    const settings = await this.prisma.platformSetting.findMany();
    const result: Record<string, any> = {};

    settings.forEach((setting) => {
      try {
        result[setting.key] = JSON.parse(setting.value);
      } catch {
        result[setting.key] = setting.value;
      }
    });

    if (result[REGISTRATION_UNIVERSITY_SETTING] !== undefined) {
      result[REGISTRATION_UNIVERSITY_SETTING] = normalizeUniversityName(result[REGISTRATION_UNIVERSITY_SETTING]);
    }

    for (const [key, alias] of Object.entries(CANONICAL_ALIASES)) {
      if (result[key] === undefined && result[alias] !== undefined) {
        result[key] = result[alias];
      }
    }

    if (result[ATTENDANCE_POINTS_SETTING] === undefined) {
      result[ATTENDANCE_POINTS_SETTING] = DEFAULT_ATTENDANCE_POINTS_PER_SESSION;
    }

    if (result[THEME_SECRETS_OF_CP_ENABLED_SETTING] === undefined) {
      result[THEME_SECRETS_OF_CP_ENABLED_SETTING] = true;
      result["enableSecretsOfCpTheme"] = true;
    }

    if (result[THEME_DEFAULT_SITE_THEME_SETTING] === undefined) {
      result[THEME_DEFAULT_SITE_THEME_SETTING] = "dark";
      result["defaultSiteTheme"] = "dark";
    }

    if (result[THEME_FORCE_DEFAULT_THEME_SETTING] === undefined) {
      result[THEME_FORCE_DEFAULT_THEME_SETTING] = false;
      result["forceDefaultTheme"] = false;
    }

    if (result[SCORING_RULES_SHEET_SETTING] === undefined) {
      result[SCORING_RULES_SHEET_SETTING] = DEFAULT_SHEET_SCORING_CONFIG;
    }
    if (result[SCORING_RULES_CONTEST_SETTING] === undefined) {
      result[SCORING_RULES_CONTEST_SETTING] = DEFAULT_CONTEST_SCORING_CONFIG;
    }

    return result;
  }

  async getPublicThemeConfig() {
    const settings = await this.getSettings();
    const secretsOfCpEnabled = Boolean(
      settings[THEME_SECRETS_OF_CP_ENABLED_SETTING] ?? settings.enableSecretsOfCpTheme ?? true,
    );
    let defaultSiteTheme = String(
      settings[THEME_DEFAULT_SITE_THEME_SETTING] ?? settings.defaultSiteTheme ?? "dark",
    ).toLowerCase().trim();

    if (!["light", "dark", "secrets-of-cp"].includes(defaultSiteTheme)) {
      defaultSiteTheme = "dark";
    }

    // Atomic fallback rule: If Secrets of CP is disabled, it cannot be default theme
    if (defaultSiteTheme === "secrets-of-cp" && !secretsOfCpEnabled) {
      defaultSiteTheme = "dark";
    }

    const forceDefaultTheme = Boolean(
      settings[THEME_FORCE_DEFAULT_THEME_SETTING] ?? settings.forceDefaultTheme ?? false,
    );

    return {
      secretsOfCpEnabled,
      enableSecretsOfCpTheme: secretsOfCpEnabled,
      defaultSiteTheme,
      forceDefaultTheme,
    };
  }

  async getRegistrationConfig(): Promise<RegistrationConfig> {
    const rows = await this.prisma.platformSetting.findMany({
      where: {
        key: {
          in: [
            REGISTRATION_UNIVERSITY_SETTING,
            REGISTRATION_EMAIL_DOMAIN_SETTING,
            REGISTRATION_FACULTIES_SETTING,
            REGISTRATION_FACULTIES_CONFIG_SETTING,
            REGISTRATION_ACADEMIC_LEVELS_CONFIG_SETTING,
          ],
        },
      },
    });

    const byKey = new Map(rows.map((row) => [row.key, parseStoredSetting(row.value)]));
    const universityRaw = byKey.get(REGISTRATION_UNIVERSITY_SETTING);
    const domainRaw = byKey.get(REGISTRATION_EMAIL_DOMAIN_SETTING);
    const facultiesRaw = byKey.get(REGISTRATION_FACULTIES_SETTING);
    const facultiesConfigRaw = byKey.get(REGISTRATION_FACULTIES_CONFIG_SETTING);
    const levelsConfigRaw = byKey.get(REGISTRATION_ACADEMIC_LEVELS_CONFIG_SETTING);

    const universityName = normalizeUniversityName(universityRaw);

    const normalizedDomain = typeof domainRaw === "string" ? domainRaw.trim().toLowerCase().replace(/^@+/, "") : "";
    const allowedEmailDomain = DOMAIN_RE.test(normalizedDomain) ? normalizedDomain : null;

    // Faculty configs
    const DEFAULT_FACULTIES: FacultyConfig[] = [
      { name: "CS", code: "2", isActive: true },
      { name: "B", code: "3", isActive: true },
      { name: "PH", code: "1", isActive: true },
      { name: "ENG", code: "4", isActive: true },
    ];
    let allFaculties: FacultyConfig[] = Array.isArray(facultiesConfigRaw)
      ? facultiesConfigRaw.map((f: any) => ({
          name: String(f.name || "").trim(),
          code: String(f.code || "").trim(),
          isActive: Boolean(f.isActive !== false),
        })).filter((f) => Boolean(f.name))
      : DEFAULT_FACULTIES;

    // If facultiesRaw exists but not facultiesConfigRaw, harmonize with deduplication
    if (!facultiesConfigRaw && Array.isArray(facultiesRaw)) {
      const seen = new Set<string>();
      const deduped: string[] = [];
      for (const f of facultiesRaw) {
        const trimmed = String(f || "").trim();
        const lower = trimmed.toLowerCase();
        if (trimmed && !seen.has(lower)) {
          seen.add(lower);
          deduped.push(trimmed);
        }
      }
      allFaculties = deduped.map((fName, idx) => ({
        name: fName,
        code: String(idx + 1),
        isActive: true,
      }));
    }

    const activeFaculties = allFaculties.filter((f) => f.isActive).map((f) => f.name);

    // Academic level configs
    const DEFAULT_LEVELS: AcademicLevelConfig[] = [
      { name: "First Year", code: "25", isActive: true, order: 1 },
      { name: "Second Year", code: "24", isActive: true, order: 2 },
      { name: "Third Year", code: "23", isActive: true, order: 3 },
      { name: "Fourth Year", code: "22", isActive: true, order: 4 },
      { name: "Fifth Year", code: "21", isActive: true, order: 5 },
      { name: "Sixth Year", code: "20", isActive: true, order: 6 },
    ];
    const allAcademicLevels: AcademicLevelConfig[] = Array.isArray(levelsConfigRaw)
      ? levelsConfigRaw.map((l: any, idx: number) => ({
          name: String(l.name || "").trim(),
          code: String(l.code || "").trim(),
          isActive: Boolean(l.isActive !== false),
          order: typeof l.order === "number" ? l.order : idx + 1,
        })).filter((l) => Boolean(l.name))
      : DEFAULT_LEVELS;

    const activeAcademicLevels = allAcademicLevels.filter((l) => l.isActive).map((l) => l.name);

    return {
      universityName,
      allowedEmailDomain,
      faculties: activeFaculties,
      allFaculties,
      activeAcademicLevels,
      allAcademicLevels,
    };
  }

  async updateSetting(key: string, value: any, actorName?: string, actorId?: string) {
    let normalizedValue = value;

    if (
      key === REGISTRATION_UNIVERSITY_SETTING ||
      key === REGISTRATION_EMAIL_DOMAIN_SETTING ||
      key === REGISTRATION_FACULTIES_SETTING ||
      key === REGISTRATION_FACULTIES_CONFIG_SETTING ||
      key === REGISTRATION_ACADEMIC_LEVELS_CONFIG_SETTING
    ) {
      if (key === REGISTRATION_UNIVERSITY_SETTING) {
        if (typeof value !== "string" || !value.trim()) {
          throw new BadRequestException("University Name is required.");
        }
        normalizedValue = normalizeUniversityName(value);
      } else if (key === REGISTRATION_EMAIL_DOMAIN_SETTING) {
        if (typeof value !== "string") {
          throw new BadRequestException("Allowed Email Domain must be a valid domain.");
        }
        const domain = value.trim().toLowerCase().replace(/^@+/, "");
        if (!DOMAIN_RE.test(domain)) {
          throw new BadRequestException("Allowed Email Domain must be a valid domain, such as oust.edu.eg.");
        }
        normalizedValue = domain;
      } else if (key === REGISTRATION_FACULTIES_CONFIG_SETTING) {
        if (!Array.isArray(value)) {
          throw new BadRequestException("Faculty configurations must be an array.");
        }
        const cleaned: FacultyConfig[] = value.map((item: any) => ({
          name: String(item.name || "").trim(),
          code: String(item.code || "").trim(),
          isActive: Boolean(item.isActive !== false),
        }));
        if (!cleaned.length || cleaned.some((f) => !f.name)) {
          throw new BadRequestException("Every faculty must have a name.");
        }
        if (cleaned.some((f) => !/^\d$/.test(f.code))) {
          throw new BadRequestException("Each faculty code must be exactly one digit (0-9).");
        }
        const facultyNames = cleaned.map((f) => f.name.toLowerCase());
        const facultyCodes = cleaned.map((f) => f.code);
        if (new Set(facultyNames).size !== facultyNames.length) {
          throw new BadRequestException("Faculty names must be unique.");
        }
        if (new Set(facultyCodes).size !== facultyCodes.length) {
          throw new BadRequestException("Each faculty must have a unique one-digit code.");
        }
        normalizedValue = cleaned;

        // Also sync legacy registration_faculties setting
        const activeNames = cleaned.filter((f) => f.isActive).map((f) => f.name);
        await this.prisma.platformSetting.upsert({
          where: { key: REGISTRATION_FACULTIES_SETTING },
          update: { value: JSON.stringify(activeNames) },
          create: { key: REGISTRATION_FACULTIES_SETTING, value: JSON.stringify(activeNames), category: "registration" },
        });
      } else if (key === REGISTRATION_ACADEMIC_LEVELS_CONFIG_SETTING) {
        if (!Array.isArray(value)) {
          throw new BadRequestException("Academic level configurations must be an array.");
        }
        const cleaned: AcademicLevelConfig[] = value.map((item: any, idx: number) => ({
          name: String(item.name || "").trim(),
          code: String(item.code || "").trim(),
          isActive: Boolean(item.isActive !== false),
          order: typeof item.order === "number" ? item.order : idx + 1,
        }));
        if (!cleaned.length || cleaned.some((l) => !l.name)) {
          throw new BadRequestException("Every academic level must have a name.");
        }
        if (cleaned.some((l) => !/^\d{2}$/.test(l.code))) {
          throw new BadRequestException("Each academic-level code must be exactly two digits (00-99).");
        }
        const levelNames = cleaned.map((l) => l.name.toLowerCase());
        const levelCodes = cleaned.map((l) => l.code);
        if (new Set(levelNames).size !== levelNames.length) {
          throw new BadRequestException("Academic-level names must be unique.");
        }
        if (new Set(levelCodes).size !== levelCodes.length) {
          throw new BadRequestException("Academic-level codes must be unique.");
        }
        if (cleaned.some((l) => !Number.isInteger(l.order) || l.order < 0)) {
          throw new BadRequestException("Academic-level order must be a non-negative integer.");
        }
        normalizedValue = cleaned;
      } else {
        if (!Array.isArray(value)) {
          throw new BadRequestException("Faculty List must be an array of faculty names.");
        }
        const cleaned = value
          .filter((faculty): faculty is string => typeof faculty === "string")
          .map((faculty) => faculty.trim())
          .filter(Boolean);
        const seen = new Set<string>();
        const unique = cleaned.filter((faculty) => {
          const keyValue = faculty.toLowerCase();
          if (seen.has(keyValue)) return false;
          seen.add(keyValue);
          return true;
        });
        normalizedValue = unique;
      }
    }

    if (key === ATTENDANCE_POINTS_SETTING) {
      const numericValue =
        typeof value === "number" ? value : Number(String(value).trim());

      if (!Number.isInteger(numericValue) || numericValue < 0) {
        throw new BadRequestException(
          `${ATTENDANCE_POINTS_SETTING} must be a whole number greater than or equal to 0.`,
        );
      }

      normalizedValue = numericValue;
    }

    // Theme Settings Validation & Atomic Fallback Rules
    if (
      key === THEME_DEFAULT_SITE_THEME_SETTING ||
      key === "defaultSiteTheme"
    ) {
      const normalizedTheme = String(value || "").toLowerCase().trim();
      if (!["light", "dark", "secrets-of-cp"].includes(normalizedTheme)) {
        throw new BadRequestException(
          "Default Site Theme must be one of: light, dark, secrets-of-cp.",
        );
      }
      if (normalizedTheme === "secrets-of-cp") {
        const currentSettings = await this.getSettings();
        const enabled = Boolean(
          currentSettings[THEME_SECRETS_OF_CP_ENABLED_SETTING] ??
          currentSettings.enableSecretsOfCpTheme ?? true,
        );
        if (!enabled) {
          throw new BadRequestException(
            "Secrets of CP theme is currently disabled and cannot be set as the default site theme.",
          );
        }
      }
      normalizedValue = normalizedTheme;
    }

    if (
      key === THEME_SECRETS_OF_CP_ENABLED_SETTING ||
      key === "enableSecretsOfCpTheme"
    ) {
      const enabled = Boolean(value);
      normalizedValue = enabled;

      if (!enabled) {
        // If Secrets of CP is being disabled, ensure it does not remain the default site theme.
        // Atomically revert default to "dark" if it was "secrets-of-cp".
        const currentSettings = await this.getSettings();
        const currentDefault = String(
          currentSettings[THEME_DEFAULT_SITE_THEME_SETTING] ??
          currentSettings.defaultSiteTheme ?? "dark",
        ).toLowerCase();

        if (currentDefault === "secrets-of-cp") {
          await this.prisma.platformSetting.upsert({
            where: { key: THEME_DEFAULT_SITE_THEME_SETTING },
            update: { value: JSON.stringify("dark") },
            create: { key: THEME_DEFAULT_SITE_THEME_SETTING, value: JSON.stringify("dark"), category: "theme" },
          });
          const alias = CANONICAL_ALIASES[THEME_DEFAULT_SITE_THEME_SETTING];
          if (alias) {
            await this.prisma.platformSetting.upsert({
              where: { key: alias },
              update: { value: JSON.stringify("dark") },
              create: { key: alias, value: JSON.stringify("dark"), category: "theme" },
            });
          }
        }
      }
    }

    if (
      key === THEME_FORCE_DEFAULT_THEME_SETTING ||
      key === "forceDefaultTheme"
    ) {
      normalizedValue = Boolean(value);
    }

    if (key === SCORING_RULES_SHEET_SETTING || key === SCORING_RULES_CONTEST_SETTING) {
      let parsed = value;
      if (typeof value === "string") {
        try {
          parsed = JSON.parse(value);
        } catch {
          throw new BadRequestException("Invalid JSON for scoring rules.");
        }
      }
      validateScoringConfig(parsed, key === SCORING_RULES_SHEET_SETTING ? "Sheet scoring" : "Contest scoring");
      const normalized = normalizeScoringConfig(parsed);
      const existing = await this.prisma.platformSetting.findUnique({ where: { key } });
      let currentVersion = 0;
      if (existing?.value) {
        try {
          currentVersion = JSON.parse(existing.value)?.version || 0;
        } catch {}
      }
      normalizedValue = {
        ...normalized,
        version: currentVersion + 1,
        updatedAt: new Date().toISOString(),
        updatedBy: actorName || "Admin",
      };
    }

    const serialized =
      typeof normalizedValue === "string"
        ? normalizedValue
        : JSON.stringify(normalizedValue);

    const isThemeSetting =
      key.startsWith("theme_") ||
      key === "enableSecretsOfCpTheme" ||
      key === "defaultSiteTheme" ||
      key === "forceDefaultTheme";

    const updated = await this.prisma.platformSetting.upsert({
      where: { key },
      update: { value: serialized },
      create: {
        key,
        value: serialized,
        category:
          key === ATTENDANCE_POINTS_SETTING
            ? "attendance"
            : key.startsWith("registration_")
              ? "registration"
              : isThemeSetting
                ? "theme"
                : key.startsWith("scoring_rules_")
                  ? "scoring"
                  : "general",
      },
    });

    const alias = CANONICAL_ALIASES[key];
    if (alias) {
      await this.prisma.platformSetting.upsert({
        where: { key: alias },
        update: { value: serialized },
        create: {
          key: alias,
          value: serialized,
          category: isThemeSetting ? "theme" : "general",
        },
      });
    }

    await this.prisma.auditLog.create({
      data: {
        actorId: actorId || null,
        actorNameSnapshot: actorName || "Admin",
        actor: actorName || "Admin",
        action: "Settings Update",
        target: key,
        metadata: `Updated setting ${key}`,
        status: "Success",
      },
    });

    return updated;
  }

  private async readScoringConfig(
    type: "SHEET" | "CONTEST",
  ): Promise<ActivityScoringConfig> {
    const key = type === "SHEET" ? SCORING_RULES_SHEET_SETTING : SCORING_RULES_CONTEST_SETTING;
    const fallback = type === "SHEET" ? DEFAULT_SHEET_SCORING_CONFIG : DEFAULT_CONTEST_SCORING_CONFIG;
    const setting = await this.prisma.platformSetting.findUnique({ where: { key } });

    // Defaults are allowed only when the setting row genuinely does not exist.
    if (!setting) return fallback;
    if (typeof setting.value !== "string" || setting.value.trim() === "") {
      throw new BadRequestException(
        `${type} scoring configuration ('${key}') is corrupted: stored value is empty or not a string.`,
      );
    }

    let parsed: any;
    try {
      parsed = JSON.parse(setting.value);
    } catch (err: any) {
      throw new BadRequestException(
        `${type} scoring configuration ('${key}') is corrupted: invalid JSON (${err.message})`,
      );
    }
    try {
      validateScoringConfig(parsed, `${type} scoring configuration ('${key}')`);
    } catch (err: any) {
      throw new BadRequestException(
        `${type} scoring configuration ('${key}') is invalid: ${err.message}`,
      );
    }
    return normalizeScoringConfig(parsed);
  }

  async getScoringRules(): Promise<ScoringRulesSettings> {
    const captureConfigurationError = async (type: "SHEET" | "CONTEST") => {
      try {
        return { config: await this.readScoringConfig(type) };
      } catch (error: any) {
        // Only a known invalid stored configuration is recoverable through the
        // explicit per-setting reset UI. Database/network/permission failures must
        // remain request failures and must never be mistaken for corrupt settings.
        if (error instanceof BadRequestException) return { error };
        throw error;
      }
    };

    const [sheetResult, contestResult] = await Promise.all([
      captureConfigurationError("SHEET"),
      captureConfigurationError("CONTEST"),
    ]);

    const sheetConfig = "config" in sheetResult ? sheetResult.config : undefined;
    const contestConfig = "config" in contestResult ? contestResult.config : undefined;
    const sheetError = "error" in sheetResult ? sheetResult.error : undefined;
    const contestError = "error" in contestResult ? contestResult.error : undefined;
    const errors: { sheet?: string; contest?: string } = {};
    if (sheetError) errors.sheet = sheetError.message || "Sheet scoring configuration could not be loaded.";
    if (contestError) errors.contest = contestError.message || "Contest scoring configuration could not be loaded.";

    return {
      ...(sheetConfig ? { sheet: sheetConfig } : {}),
      ...(contestConfig ? { contest: contestConfig } : {}),
      ...(Object.keys(errors).length ? { errors } : {}),
    };
  }

  async getScoringConfigForType(type: "SHEET" | "CONTEST" | string): Promise<ActivityScoringConfig> {
    return this.readScoringConfig(type === "CONTEST" ? "CONTEST" : "SHEET");
  }

  async updateScoringRules(
    dto: UpdateScoringRulesDto,
    actorName?: string,
    actorId?: string,
  ): Promise<ScoringRulesSettings> {
    if (!dto.sheet && !dto.contest) {
      throw new BadRequestException("Provide a Sheet or Contest scoring configuration to update.");
    }

    // Validate every submitted config before writing anything, so a bad second
    // config cannot leave a partially-applied two-config update.
    if (dto.sheet) validateScoringConfig(dto.sheet as any, "Sheet scoring config");
    if (dto.contest) validateScoringConfig(dto.contest as any, "Contest scoring config");

    const previous: Record<string, any> = {};
    const updated: Record<string, ActivityScoringConfig> = {};

    await this.prisma.$transaction(async (tx) => {
      const updateOne = async (
        type: "SHEET" | "CONTEST",
        submitted: ActivityScoringConfig | undefined,
      ) => {
        if (!submitted) return;
        const key = type === "SHEET" ? SCORING_RULES_SHEET_SETTING : SCORING_RULES_CONTEST_SETTING;
        const description = type === "SHEET" ? "Scoring rules for Sheet activities" : "Scoring rules for Contest activities";
        validateScoringConfig(submitted as any, `${type} scoring config`);
        const normalized = normalizeScoringConfig(submitted as any);

        // Read only the setting being changed. A corrupted sibling setting must never
        // block or be overwritten during an independent recovery operation.
        const stored = await tx.platformSetting.findUnique({ where: { key } });
        let nextVersion = 1;
        if (stored && typeof stored.value === "string" && stored.value.trim()) {
          let oldValue: any;
          try {
            oldValue = JSON.parse(stored.value);
          } catch {
            previous[type.toLowerCase()] = { status: "CORRUPTED", repaired: true };
            // Invalid JSON has no trustworthy embedded version.
            nextVersion = 1;
          }
          if (oldValue !== undefined) {
            const oldVersion = Number(oldValue?.version || 1);
            nextVersion = Number.isSafeInteger(oldVersion) && oldVersion > 0 ? oldVersion + 1 : 2;
            try {
              validateScoringConfig(oldValue, `${type} previous scoring config`);
              previous[type.toLowerCase()] = oldValue;
            } catch {
              previous[type.toLowerCase()] = { status: "CORRUPTED", repaired: true, previousVersion: nextVersion - 1 };
            }
          }
        } else if (stored) {
          previous[type.toLowerCase()] = { status: "CORRUPTED", repaired: true };
          nextVersion = 1;
        } else {
          previous[type.toLowerCase()] = null;
        }

        const value: ActivityScoringConfig = {
          ...normalized,
          version: nextVersion,
          updatedAt: new Date().toISOString(),
          updatedBy: actorName || "Admin",
        };

        await tx.platformSetting.upsert({
          where: { key },
          update: { value: JSON.stringify(value) },
          create: { key, value: JSON.stringify(value), category: "scoring", description },
        });
        updated[type.toLowerCase()] = value;
      };

      await updateOne("SHEET", dto.sheet as any);
      await updateOne("CONTEST", dto.contest as any);

      await tx.auditLog.create({
        data: {
          actorId: actorId || null,
          actorNameSnapshot: actorName || "Admin",
          actor: actorName || "Admin",
          action: "Update Scoring Rules",
          target: "scoring_rules",
          metadata: JSON.stringify({ previous, updated }),
          status: "Success",
        },
      });
    });

    // Return both independently readable configs; one remaining corrupted config is
    // represented in `errors` and does not undo the successful repair.
    return this.getScoringRules();
  }

  previewScoring(dto: PreviewScoringDto) {
    const config: ActivityScoringConfig = {
      method: dto.method,
      threshold: dto.threshold,
      rankRules: dto.rankRules,
      version: 1,
    };
    validateScoringConfig(config, "Preview config");

    let sampleInputs = dto.sampleValues;
    if (!sampleInputs || sampleInputs.length === 0) {
      sampleInputs =
        dto.method === "THRESHOLD"
          ? [0, 1, 2, 3, 4, 5, 9, 10, 12, 15, 20]
          : [1, 2, 3, 4, 5, 10, 15, 20, 50];
    }

    return sampleInputs.map((val) => {
      const calc = calculateRowPoints(
        dto.method === "THRESHOLD" ? { solvedCount: val } : { rank: val },
        config,
        false,
      );
      return {
        input: val,
        points: calc.points,
        formula: calc.formula,
      };
    });
  }
}
