import { Injectable } from "@nestjs/common";
import * as sanitizeHtmlLib from "sanitize-html";
import { BUILTIN_EMAIL_LAYOUTS, DEFAULT_COMMUNITY_NAME } from "./email.constants";
import { EmailRecipientContext } from "./email.types";

const ALLOWED_TAGS = [
  "a", "abbr", "b", "blockquote", "br", "button", "code", "div", "em", "hr", "i",
  "img", "li", "ol", "p", "pre", "span", "strong", "table", "tbody", "td", "tfoot",
  "th", "thead", "tr", "u", "ul", "h1", "h2", "h3", "h4", "small",
];

const ALLOWED_STYLE_PROPERTIES = [
  "color", "background", "background-color", "font-size", "font-family", "font-weight", "font-style",
  "text-decoration", "text-align", "vertical-align", "margin", "margin-top", "margin-right", "margin-bottom",
  "margin-left", "padding", "padding-top", "padding-right", "padding-bottom", "padding-left", "border",
  "border-radius", "width", "height", "line-height", "letter-spacing",
];

const SAFE_CSS_VALUE = /^(?!.*(?:url\s*\(|expression\s*\(|@import|behavior\s*:|-moz-binding|javascript\s*:|data\s*:)).*$/is;

const SANITIZE_OPTIONS: sanitizeHtmlLib.IOptions = {
  allowedTags: ALLOWED_TAGS,
  disallowedTagsMode: "completelyDiscard",
  allowedAttributes: {
    "*": ["class", "style"],
    a: ["href", "title", "target", "rel"],
    img: ["src", "alt", "title", "width", "height"],
    table: ["width", "align"],
    td: ["colspan", "rowspan", "width", "align"],
    th: ["colspan", "rowspan", "width", "align"],
  },
  allowedSchemes: ["http", "https", "mailto", "cid"],
  allowedSchemesByTag: {
    img: ["http", "https", "cid"],
    a: ["http", "https", "mailto"],
  },
  allowProtocolRelative: false,
  allowedStyles: Object.fromEntries(
    ALLOWED_TAGS.map((tag) => [
      tag, Object.fromEntries(ALLOWED_STYLE_PROPERTIES.map((property) => [property, [SAFE_CSS_VALUE]])),
    ]),
  ),
  enforceHtmlBoundary: false,
};

@Injectable()
export class EmailRenderer {
  renderSubject(subject: string, context: EmailRecipientContext): string {
    return this.replaceVariables(String(subject || ""), context, false);
  }

  renderText(text: string | null | undefined, context: EmailRecipientContext): string {
    return this.replaceVariables(String(text || ""), context, false);
  }

  renderHtml(html: string, context: EmailRecipientContext, layout = "default", subject = ""): string {
    const substituted = this.replaceVariables(String(html || ""), context, true);
    const sanitized = sanitizeHtml(substituted);
    return applyLayout(sanitized, layout, subject, context);
  }

  createPlainTextFromHtml(html: string): string {
    return String(html || "")
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/p>/gi, "\n\n")
      .replace(/<\/div>/gi, "\n")
      .replace(/<[^>]+>/g, "")
      .replace(/&nbsp;/g, " ")
      .replace(/&amp;/g, "&")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
  }

  getLayouts() {
    return Object.entries(BUILTIN_EMAIL_LAYOUTS).map(([id, name]) => ({ id, name }));
  }

  private replaceVariables(input: string, context: EmailRecipientContext, html: boolean) {
    return input.replace(/{{\s*([a-zA-Z0-9_.]+)\s*}}/g, (_, key: string) => {
      const value = lookup(context, key);
      return html ? escapeHtml(value) : value;
    });
  }
}

function lookup(context: EmailRecipientContext, path: string): string {
  const parts = path.split(".");
  let current: any = context;
  for (const part of parts) {
    if (!current || typeof current !== "object") return "";
    current = current[part];
  }
  return current === undefined || current === null ? "" : String(current);
}

export function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function sanitizeHtml(input: string): string {
  return sanitizeHtmlLib(String(input || ""), SANITIZE_OPTIONS);
}

function applyLayout(html: string, layout: string, subject: string, context: EmailRecipientContext): string {
  const title = escapeHtml(subject || DEFAULT_COMMUNITY_NAME);
  const previewText = escapeHtml(context.community.name || DEFAULT_COMMUNITY_NAME);
  const content = html || "<p style=\"font-family:Arial,sans-serif;color:#334155;\">&nbsp;</p>";

  if (layout === "none") {
    return content;
  }

  if (layout === "minimal") {
    return `<!doctype html><html><body style="margin:0;background:#fff;color:#0f172a;font-family:Arial,sans-serif;"><div style="max-width:680px;margin:0 auto;padding:32px 20px;">${content}</div></body></html>`;
  }

  const accent = layout === "invitation" ? "#2563eb" : layout === "announcement" ? "#7c3aed" : "#0f766e";
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title></head><body style="margin:0;background:#f8fafc;color:#0f172a;font-family:Arial,Helvetica,sans-serif;"><div style="display:none;max-height:0;overflow:hidden;opacity:0;">${previewText}</div><div style="padding:28px 14px;"><div style="max-width:680px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:16px;overflow:hidden;"><div style="padding:18px 24px;background:${accent};color:#fff;font-weight:700;letter-spacing:.02em;">${escapeHtml(context.community.name || DEFAULT_COMMUNITY_NAME)}</div><div style="padding:28px 24px;">${content}</div><div style="padding:18px 24px;border-top:1px solid #e2e8f0;color:#64748b;font-size:12px;">Automated outbound email from ${escapeHtml(context.community.name || DEFAULT_COMMUNITY_NAME)}.</div></div></div></body></html>`;
}
