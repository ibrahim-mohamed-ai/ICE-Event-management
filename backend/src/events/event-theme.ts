import { BadRequestException } from "@nestjs/common";
import { escapeHtml } from "../emails/email.renderer";

export type EventThemeConfig = {
  themeName: string;
  primaryColor: string;
  accentColor: string;
  backgroundColor: string;
  surfaceColor: string;
  textColor: string;
  mutedTextColor: string;
  borderColor: string;
  fontFamily: "sans" | "serif" | "mono";
  formLayout: "centered" | "split";
  borderRadius: "sharp" | "rounded" | "soft";
  buttonStyle: "solid" | "outline" | "pill";
  logoUrl: string | null;
  heroImageUrl: string | null;
  backgroundImageUrl: string | null;
  formImageUrl: string | null;
  emailBannerUrl: string | null;
  formHeading: string;
  formSubheading: string;
  submitButtonText: string;
  successTitle: string;
  successMessage: string;
  footerText: string;
  emailFooterText: string;
};

export const DEFAULT_EVENT_THEME_CONFIG: EventThemeConfig = {
  themeName: "ICE OUST",
  primaryColor: "#073F40",
  accentColor: "#D6A943",
  backgroundColor: "#F7F5EE",
  surfaceColor: "#FFFFFF",
  textColor: "#193B3C",
  mutedTextColor: "#718788",
  borderColor: "#DDE5E1",
  fontFamily: "sans",
  formLayout: "centered",
  borderRadius: "rounded",
  buttonStyle: "solid",
  logoUrl: null,
  heroImageUrl: null,
  backgroundImageUrl: null,
  formImageUrl: null,
  emailBannerUrl: null,
  formHeading: "",
  formSubheading: "",
  submitButtonText: "Submit Registration",
  successTitle: "Registration Confirmed!",
  successMessage: "Your registration has been processed. Please check your email for updates.",
  footerText: "ICE — Innovation, Creativity & Entrepreneurship Center · OUST",
  emailFooterText: "We look forward to seeing you at the event.",
};

const COLOR_FIELDS = ["primaryColor", "accentColor", "backgroundColor", "surfaceColor", "textColor", "mutedTextColor", "borderColor"] as const;
const URL_FIELDS = ["logoUrl", "heroImageUrl", "backgroundImageUrl", "formImageUrl", "emailBannerUrl"] as const;
const TEXT_LIMITS: Record<string, number> = {
  themeName: 60,
  formHeading: 120,
  formSubheading: 500,
  submitButtonText: 50,
  successTitle: 120,
  successMessage: 600,
  footerText: 220,
  emailFooterText: 500,
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function normalizeUrl(value: unknown, field: string): string | null {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value !== "string") throw new BadRequestException(`${field} must be a URL string.`);
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (trimmed.length > 2048 || /[\u0000-\u001f\\"'<>]/.test(trimmed)) {
    throw new BadRequestException(`${field} is not a valid image URL.`);
  }
  const isHttps = /^https:\/\//i.test(trimmed);
  const isLocalPath = trimmed.startsWith("/") && !trimmed.startsWith("//");
  if (!isHttps && !isLocalPath) throw new BadRequestException(`${field} must use HTTPS or a site-relative path.`);
  return trimmed;
}

/** Validates and canonicalizes event-owned branding. Only explicit supported fields are persisted. */
export function normalizeEventThemeConfig(input?: unknown, existing?: unknown): EventThemeConfig {
  const existingRecord = isRecord(existing) ? existing : {};
  if (input !== undefined && input !== null && !isRecord(input)) {
    throw new BadRequestException("themeConfig must be an object.");
  }
  const inputRecord = isRecord(input) ? input : {};
  const candidate: Record<string, unknown> = {
    ...DEFAULT_EVENT_THEME_CONFIG,
    ...existingRecord,
    ...inputRecord,
  };

  for (const field of COLOR_FIELDS) {
    const value = candidate[field];
    if (typeof value !== "string" || !/^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(value.trim())) {
      throw new BadRequestException(`${field} must be a valid HEX color such as #2563eb.`);
    }
    candidate[field] = value.trim().toLowerCase();
  }

  const enumRules: Record<string, readonly string[]> = {
    fontFamily: ["sans", "serif", "mono"],
    formLayout: ["centered", "split"],
    borderRadius: ["sharp", "rounded", "soft"],
    buttonStyle: ["solid", "outline", "pill"],
  };
  for (const [field, allowed] of Object.entries(enumRules)) {
    if (typeof candidate[field] !== "string" || !allowed.includes(candidate[field] as string)) {
      throw new BadRequestException(`${field} is not a supported theme option.`);
    }
  }

  for (const field of URL_FIELDS) candidate[field] = normalizeUrl(candidate[field], field);
  for (const [field, maxLength] of Object.entries(TEXT_LIMITS)) {
    const value = candidate[field];
    if (typeof value !== "string") throw new BadRequestException(`${field} must be text.`);
    const trimmed = value.trim();
    if (trimmed.length > maxLength) throw new BadRequestException(`${field} must be ${maxLength} characters or fewer.`);
    candidate[field] = trimmed;
  }

  return Object.fromEntries([
    ...Object.keys(DEFAULT_EVENT_THEME_CONFIG).map((key) => [key, candidate[key]]),
  ]) as EventThemeConfig;
}

/** Safe reader for older/previously persisted JSON values; malformed old values fall back to defaults. */
export function readEventThemeConfig(value?: unknown): EventThemeConfig {
  if (!isRecord(value)) return { ...DEFAULT_EVENT_THEME_CONFIG };
  try {
    return normalizeEventThemeConfig(value);
  } catch {
    return { ...DEFAULT_EVENT_THEME_CONFIG };
  }
}

function isHexColor(value: unknown): value is string {
  return typeof value === "string" && /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(value.trim());
}

function safeEmailImageUrl(value: unknown, frontendBaseUrl?: string): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 2048 || /[\u0000-\u001f\\\"'<>]/.test(trimmed)) return null;
  if (/^https:\/\//i.test(trimmed)) return trimmed;
  if (!trimmed.startsWith("/") || trimmed.startsWith("//") || !frontendBaseUrl) return null;
  try {
    const base = new URL(frontendBaseUrl);
    if (base.protocol !== "https:" && base.hostname !== "localhost" && base.hostname !== "127.0.0.1") return null;
    return new URL(trimmed, base).toString();
  } catch {
    return null;
  }
}

/** Wraps the editable email body in the event's own email brand without changing the stored template. */
export function wrapEventEmailHtml(html: string, event: any, emailSettings?: any): string {
  const theme = readEventThemeConfig(event?.themeConfig);
  // Once an event has a persisted theme, it is the canonical visual identity. For legacy
  // events that still have themeConfig = NULL, preserve their existing email brand settings.
  const hasStoredTheme = isRecord(event?.themeConfig);
  const frontendBaseUrl = typeof process !== "undefined" ? process.env.FRONTEND_URL : undefined;
  const accent = !hasStoredTheme && isHexColor(emailSettings?.accentColor)
    ? emailSettings.accentColor.trim()
    : theme.accentColor;
  const themedBanner = safeEmailImageUrl(theme.emailBannerUrl, frontendBaseUrl)
    || safeEmailImageUrl(theme.heroImageUrl, frontendBaseUrl)
    || safeEmailImageUrl(event?.coverImage, frontendBaseUrl);
  const bannerUrl = hasStoredTheme
    ? themedBanner
    : safeEmailImageUrl(emailSettings?.bannerUrl, frontendBaseUrl) || themedBanner;
  const logoUrl = safeEmailImageUrl(theme.logoUrl, frontendBaseUrl);
  const emailFont = theme.fontFamily === "serif"
    ? "Georgia, 'Times New Roman', serif"
    : theme.fontFamily === "mono"
      ? "'Courier New', Courier, monospace"
      : "Arial, Helvetica, sans-serif";
  const radius = theme.borderRadius === "sharp" ? "4px" : theme.borderRadius === "soft" ? "24px" : "14px";
  const eventTitle = escapeHtml(String(event?.title || "Event"));
  const banner = bannerUrl
    ? `<img src="${escapeHtml(bannerUrl)}" alt="${eventTitle}" style="display:block;width:100%;max-height:240px;object-fit:cover;border:0;"/>`
    : "";
  const logo = logoUrl
    ? `<div style="text-align:center;margin:0 0 18px 0;"><img src="${escapeHtml(logoUrl)}" alt="${eventTitle} logo" style="max-width:180px;max-height:64px;object-fit:contain;border:0;"/></div>`
    : "";
  const footerText = theme.emailFooterText
    ? `<div style="padding:18px 24px 22px;text-align:center;font-size:12px;line-height:1.5;color:${theme.mutedTextColor};">${escapeHtml(theme.emailFooterText)}</div>`
    : "";

  return `<div style="margin:0;padding:24px 10px;background-color:${theme.backgroundColor};font-family:${emailFont};color:${theme.textColor};">
    <div style="max-width:640px;margin:0 auto;background-color:${theme.surfaceColor};border:1px solid ${theme.borderColor};border-top:4px solid ${theme.primaryColor};border-radius:${radius};overflow:hidden;">
      ${banner}
      <div style="padding:26px 24px 8px;">${logo}<div style="height:3px;background-color:${accent};border-radius:4px;margin-bottom:22px;"></div>${html}</div>
      ${footerText}
    </div>
  </div>`;
}

export function appendEventEmailFooterText(text: string, event: any): string {
  const footer = readEventThemeConfig(event?.themeConfig).emailFooterText;
  return footer ? `${text || ""}${text ? "\n\n" : ""}${footer}` : (text || "");
}
