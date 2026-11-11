import { Injectable, ServiceUnavailableException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import { randomUUID } from "node:crypto";
import * as nodemailer from "nodemailer";

export type MailAttachment = {
  filename: string;
  path?: string;
  content?: Buffer | string;
  contentType?: string;
  cid?: string;
};

export type MailDeliveryResult = {
  delivered: boolean;
  mode: "smtp" | "file";
  messageId?: string;
  error?: string;
};

@Injectable()
export class MailService {
  private transporter: nodemailer.Transporter | null = null;

  constructor(private readonly config: ConfigService) {}

  private getMailConfig() {
    return this.config.get<{
      transport: string;
      host: string;
      port: number;
      user: string;
      password: string;
      from: string;
      secure: boolean;
      devOutboxDir: string;
    }>("mail");
  }

  private getTransporter(): nodemailer.Transporter {
    if (this.transporter) return this.transporter;
    const mail = this.getMailConfig();
    if (!mail) throw new ServiceUnavailableException("Email delivery is not configured.");

    if (mail.transport === "file") {
      const nodeEnv = this.config.get<string>("nodeEnv") || process.env.NODE_ENV || "development";
      if (nodeEnv === "production") throw new ServiceUnavailableException("File email transport is disabled in production.");
      this.transporter = nodemailer.createTransport({
        streamTransport: true,
        buffer: true,
        newline: "unix",
        disableFileAccess: true,
        disableUrlAccess: true,
      });
      return this.transporter;
    }

    if (mail.transport !== "smtp") throw new ServiceUnavailableException("Unsupported email transport.");
    if (!mail.host || !mail.from) throw new ServiceUnavailableException("SMTP email delivery is not configured.");
    if ((this.config.get<string>("nodeEnv") || process.env.NODE_ENV) === "production" && !process.env.MAIL_FROM) {
      throw new ServiceUnavailableException("MAIL_FROM is required in production.");
    }

    this.transporter = nodemailer.createTransport({
      host: mail.host,
      port: mail.port || 587,
      secure: mail.secure || mail.port === 465,
      auth: mail.user ? { user: mail.user, pass: mail.password } : undefined,
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 30_000,
      disableFileAccess: true,
      disableUrlAccess: true,
    });
    return this.transporter;
  }

  async sendOutboundEmail(input: {
    to: string;
    subject: string;
    html: string;
    text: string;
    attachments?: MailAttachment[];
    replyTo?: string;
    messageId?: string;
  }): Promise<MailDeliveryResult> {
    const mail = this.getMailConfig();
    const transporter = this.getTransporter();
    const from = mail?.from || "ICPC OUST Community <no-reply@oust.edu.eg>";
    const info = await transporter.sendMail({
      from,
      to: input.to,
      subject: input.subject,
      html: input.html,
      text: input.text,
      attachments: input.attachments || [],
      replyTo: input.replyTo,
      messageId: input.messageId,
      textEncoding: "base64",
    });

    if (mail?.transport === "file") {
      const dir = path.resolve(process.cwd(), mail.devOutboxDir || ".mail-outbox");
      await fs.mkdir(dir, { recursive: true });
      const filename = `${new Date().toISOString().replace(/[:.]/g, "-")}-${randomUUID()}.eml`;
      const message = Buffer.isBuffer(info.message) ? info.message : Buffer.from(String(info.message));
      await fs.writeFile(path.join(dir, filename), message);
      return { delivered: false, mode: "file", messageId: info.messageId || input.messageId };
    }

    // Nodemailer can resolve successfully even when one or more recipients are rejected.
    // This application sends one recipient at a time, so count the dispatch as accepted
    // only when the target recipient appears in `accepted` and not in `rejected`.
    const normalizeAddress = (value: unknown): string => {
      if (typeof value === "string") {
        const bracketed = value.match(/<([^<>]+)>/);
        return (bracketed?.[1] || value).trim().toLowerCase();
      }
      if (value && typeof value === "object" && "address" in value) {
        const address = (value as { address?: unknown }).address;
        if (typeof address === "string") return address.trim().toLowerCase();
      }
      return "";
    };
    const acceptedRecipients: string[] = Array.isArray(info.accepted) ? info.accepted.map(normalizeAddress) : [];
    const rejectedRecipients: string[] = Array.isArray(info.rejected) ? info.rejected.map(normalizeAddress) : [];
    const bracketedTargets = [...input.to.matchAll(/<([^<>]+)>/g)].map((match) => normalizeAddress(match[1]));
    const intendedRecipients = bracketedTargets.length > 0
      ? bracketedTargets
      : input.to.split(",").map(normalizeAddress).filter(Boolean);
    const recipientAccepted = intendedRecipients.length > 0 && intendedRecipients.every((address) => acceptedRecipients.includes(address));
    const recipientRejected = intendedRecipients.some((address) => rejectedRecipients.includes(address));

    return {
      delivered: recipientAccepted && !recipientRejected,
      mode: "smtp",
      messageId: info.messageId || input.messageId,
    };
  }

  async sendVerificationEmail(input: {
    to: string;
    name: string;
    verificationUrl: string;
    expiresInHours: number;
  }): Promise<MailDeliveryResult> {
    const escapedName = escapeHtml(input.name);
    const escapedUrl = escapeHtml(input.verificationUrl);
    const text = [
      "ICPC OUST Community", "", `Hello ${input.name},`, "",
      "Your account has been created and your email address needs to be verified.",
      `This verification link expires in ${input.expiresInHours} hours.`, "",
      `Verify your email: ${input.verificationUrl}`, "",
      "If the button does not work, copy and paste the verification link into your browser.", "",
      "If you did not create this account, you can ignore this email.", "", "ICPC OUST Community",
    ].join("\n");
    const html = `<!doctype html><html lang="en"><body style="margin:0;background:#0b1220;color:#e5e7eb;font-family:Arial,sans-serif;"><div style="max-width:620px;margin:0 auto;padding:40px 20px;"><div style="border:1px solid #24324a;border-radius:16px;background:#111827;padding:32px;"><div style="font-size:13px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:#60a5fa;">ICPC OUST Community</div><h1 style="margin:12px 0 16px;font-size:28px;color:#f8fafc;">Verify your email</h1><p style="font-size:15px;line-height:1.7;color:#cbd5e1;">Hello ${escapedName},</p><p style="font-size:15px;line-height:1.7;color:#cbd5e1;">Your account has been created. Please verify your email address to confirm ownership of the mailbox.</p><p style="font-size:14px;color:#94a3b8;">This link expires in ${input.expiresInHours} hours.</p><p style="margin:28px 0;"><a href="${escapedUrl}" style="display:inline-block;padding:12px 20px;border-radius:10px;background:#2563eb;color:#fff;text-decoration:none;font-weight:700;">Verify Email</a></p><p style="font-size:13px;line-height:1.6;color:#94a3b8;">If you cannot click the button, copy and paste this link into your browser:</p><p style="word-break:break-all;font-size:12px;line-height:1.6;color:#93c5fd;">${escapedUrl}</p><p style="margin-top:28px;font-size:12px;color:#64748b;">If you did not create this account, you can safely ignore this email.</p></div></div></body></html>`;
    return this.sendOutboundEmail({ to: input.to, subject: "Verify your ICPC OUST Community email", html, text, attachments: [] });
  }

  async sendPasswordResetEmail(input: {
    to: string;
    name: string;
    resetUrl: string;
    expiresInMinutes: number;
  }): Promise<MailDeliveryResult> {
    const escapedName = escapeHtml(input.name);
    const escapedUrl = escapeHtml(input.resetUrl);
    const text = [
      "ICPC OUST Community", "", `Hello ${input.name},`, "",
      "We received a request to reset the password for your account.",
      `This password reset link expires in ${input.expiresInMinutes} minutes.`, "",
      `Reset your password: ${input.resetUrl}`, "",
      "If you did not request a password reset, you can safely ignore this email.", "", "ICPC OUST Community",
    ].join("\n");
    const html = `<!doctype html><html lang="en"><body style="margin:0;background:#0b1220;color:#e5e7eb;font-family:Arial,sans-serif;"><div style="max-width:620px;margin:0 auto;padding:40px 20px;"><div style="border:1px solid #24324a;border-radius:16px;background:#111827;padding:32px;"><div style="font-size:13px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:#60a5fa;">ICPC OUST Community</div><h1 style="margin:12px 0 16px;font-size:28px;color:#f8fafc;">Reset your password</h1><p style="font-size:15px;line-height:1.7;color:#cbd5e1;">Hello ${escapedName},</p><p style="font-size:15px;line-height:1.7;color:#cbd5e1;">We received a request to reset your account password. Use the button below to choose a new password.</p><p style="font-size:14px;color:#94a3b8;">This link expires in ${input.expiresInMinutes} minutes.</p><p style="margin:28px 0;"><a href="${escapedUrl}" style="display:inline-block;padding:12px 20px;border-radius:10px;background:#2563eb;color:#fff;text-decoration:none;font-weight:700;">Reset Password</a></p><p style="font-size:13px;line-height:1.6;color:#94a3b8;">If you cannot click the button, copy and paste this link into your browser:</p><p style="word-break:break-all;font-size:12px;line-height:1.6;color:#93c5fd;">${escapedUrl}</p><p style="margin-top:28px;font-size:12px;color:#64748b;">If you did not request this reset, you can safely ignore this email.</p></div></div></body></html>`;
    return this.sendOutboundEmail({ to: input.to, subject: "Reset your ICPC OUST Community password", html, text, attachments: [] });
  }

  async sendApplicationAcceptanceEmail(input: {
    to: string;
    applicantName: string;
    levelName: string;
    subgroupName?: string | null;
    messageId?: string;
  }): Promise<MailDeliveryResult> {
    const escapedName = escapeHtml(input.applicantName);
    const escapedLevel = escapeHtml(input.levelName);
    const subgroupText = input.subgroupName ? `\nAssigned Group: ${input.subgroupName}` : "";
    const subgroupHtml = input.subgroupName
      ? `<p style="font-size:15px;line-height:1.7;color:#cbd5e1;"><strong>Assigned Group:</strong> ${escapeHtml(input.subgroupName)}</p>`
      : "";
    const text = [
      "ICPC OUST Community", "", `Hello ${input.applicantName},`, "",
      "Congratulations! Your application to the ICPC OUST Community has been accepted.",
      `Assigned Level: ${input.levelName}${subgroupText}`, "",
      "Welcome to the community! Please log in to your account to view your dashboard and upcoming sessions.", "",
      "ICPC OUST Community",
    ].join("\n");
    const html = `<!doctype html><html lang="en"><body style="margin:0;background:#0b1220;color:#e5e7eb;font-family:Arial,sans-serif;"><div style="max-width:620px;margin:0 auto;padding:40px 20px;"><div style="border:1px solid #24324a;border-radius:16px;background:#111827;padding:32px;"><div style="font-size:13px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:#60a5fa;">ICPC OUST Community</div><h1 style="margin:12px 0 16px;font-size:28px;color:#f8fafc;">Application Accepted</h1><p style="font-size:15px;line-height:1.7;color:#cbd5e1;">Hello ${escapedName},</p><p style="font-size:15px;line-height:1.7;color:#cbd5e1;">Congratulations! Your application to the ICPC OUST Community has been accepted.</p><p style="font-size:15px;line-height:1.7;color:#cbd5e1;"><strong>Assigned Level:</strong> ${escapedLevel}</p>${subgroupHtml}<p style="margin-top:28px;font-size:12px;color:#64748b;">Welcome to the community! We look forward to seeing you excel.</p></div></div></body></html>`;
    return this.sendOutboundEmail({
      to: input.to,
      subject: "Welcome to ICPC OUST Community - Application Accepted",
      html,
      text,
      attachments: [],
      messageId: input.messageId,
    });
  }
}

function escapeHtml(value: string): string {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#39;");
}
