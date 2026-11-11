import { Request } from "express";
import rateLimit, { RateLimitRequestHandler } from "express-rate-limit";
import * as ipaddr from "ipaddr.js";

export const DEFAULT_AVATAR_UPLOAD_WINDOW_MS = 10 * 60 * 1000; // 10 minutes
export const DEFAULT_AVATAR_UPLOAD_MAX = 5;

export const DEFAULT_ID_CARD_UPLOAD_WINDOW_MS = 1 * 60 * 1000; // 1 minute
export const DEFAULT_ID_CARD_UPLOAD_MAX = 5;

export const DEFAULT_EMAIL_ASSET_UPLOAD_WINDOW_MS = 1 * 60 * 1000; // 1 minute
export const DEFAULT_EMAIL_ASSET_UPLOAD_MAX = 10;

export interface SingleUploadRateLimitOptions {
  windowMs?: number;
  max?: number;
}

export interface UploadRateLimitConfig {
  avatar?: SingleUploadRateLimitOptions;
  idCard?: SingleUploadRateLimitOptions;
  emailAsset?: SingleUploadRateLimitOptions;
}

export interface UploadRateLimiters {
  avatarLimiter: RateLimitRequestHandler;
  idCardLimiter: RateLimitRequestHandler;
  emailAssetLimiter: RateLimitRequestHandler;
}

/**
 * Parses a numeric string into a positive integer, or returns the fallback.
 */
export function parsePositiveInt(val: string | number | undefined, fallback: number): number {
  if (val === undefined || val === null || val === "") return fallback;
  const parsed = typeof val === "number" ? val : parseInt(String(val).trim(), 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

/**
 * Safely resolves and validates the Express 'trust proxy' setting from an environment variable string.
 * - undefined, null, or empty string -> undefined (Express default: false, no proxy trust)
 * - "false" -> boolean false (explicitly disables proxy trust)
 * - "true" -> throws an Error (permissive trust is insecure and rejected to avoid accidental IP spoofing)
 * - non-negative integer string (e.g. "1") -> number 1 (hop count)
 * - CIDR/subnet/hostname string (e.g. "loopback", "127.0.0.1", "10.0.0.0/8") -> validated string
 */
export function resolveTrustProxy(raw?: string): string | number | boolean | undefined {
  if (raw === undefined || raw === null) return undefined;
  const trimmed = String(raw).trim();
  if (trimmed === "") return undefined;
  if (trimmed.toLowerCase() === "false") return false;
  if (trimmed.toLowerCase() === "true") {
    throw new Error(
      "Insecure configuration: TRUST_PROXY=true is not permitted because it allows trivial client IP spoofing. " +
      "Configure an explicit trusted proxy CIDR or subnet (e.g. 'loopback', '127.0.0.1', '10.0.0.0/8') or hop count (e.g. '1').",
    );
  }
  const parsedInt = parseInt(trimmed, 10);
  if (!isNaN(parsedInt) && String(parsedInt) === trimmed) {
    if (parsedInt < 0) {
      throw new Error(`Invalid TRUST_PROXY configuration: hop count cannot be negative (${parsedInt}).`);
    }
    return parsedInt;
  }
  // Validate with Express/proxy-addr compile utility to guarantee safe configuration
  try {
    const { compileTrust } = require("express/lib/utils");
    compileTrust(trimmed);
  } catch (error: any) {
    throw new Error(`Invalid TRUST_PROXY configuration '${trimmed}': ${error?.message || "Invalid IP or subnet format."}`);
  }
  return trimmed;
}

/**
 * Generates a normalized rate-limiting key for an IP address.
 * - IPv4: returned as standard IPv4 address (ports stripped).
 * - IPv4-mapped IPv6: extracted and returned as standard IPv4.
 * - IPv6: masked by subnet (default /56 CIDR prefix) to group clients within the same delegated network.
 */
export function ipKeyGenerator(rawIp?: string | null, ipv6Subnet: number | false = 56): string {
  if (!rawIp || typeof rawIp !== "string") {
    return "127.0.0.1";
  }

  let ip = rawIp.trim();

  // Strip port if IPv4 with port (e.g. "192.168.1.1:8080")
  if (/^\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}:\d+$/.test(ip)) {
    ip = ip.split(":")[0];
  }

  // Bracketed IPv6 with or without port (e.g. "[2001:db8::1]:8080" or "[2001:db8::1]")
  if (ip.startsWith("[") && ip.includes("]")) {
    const match = ip.match(/^\[([a-fA-F0-9:]+)\](?::\d+)?$/);
    if (match) {
      ip = match[1];
    }
  }

  try {
    const parsed = ipaddr.process(ip);
    if (parsed.kind() === "ipv4") {
      return parsed.toString();
    }
    if (parsed.kind() === "ipv6") {
      const ipv6 = parsed as ipaddr.IPv6;
      if (ipv6Subnet === false) {
        return ipv6.toString();
      }
      const parts = [...ipv6.parts];
      const fullWords = Math.floor(ipv6Subnet / 16);
      const remBits = ipv6Subnet % 16;
      for (let i = 0; i < 8; i++) {
        if (i < fullWords) {
          // retain bits
        } else if (i === fullWords) {
          if (remBits > 0) {
            const mask = (0xffff << (16 - remBits)) & 0xffff;
            parts[i] &= mask;
          } else {
            parts[i] = 0;
          }
        } else {
          parts[i] = 0;
        }
      }
      const subnetAddr = new ipaddr.IPv6(parts);
      return `${subnetAddr.toString()}/${ipv6Subnet}`;
    }
  } catch {
    return "127.0.0.1";
  }

  return ip.toLowerCase();
}

/**
 * Normalizes an IP address without subnet aggregation (backwards-compatible helper).
 */
export function normalizeIp(rawIp?: string | null): string {
  return ipKeyGenerator(rawIp, false);
}

/**
 * Safely resolves and normalizes the client IP address from the Express request.
 * Applies IPv6 subnet grouping (/56) to group IPv6 clients while leaving IPv4 exact.
 */
export function getClientIp(req: Request, ipv6Subnet: number | false = 56): string {
  const ip = req.ip || req.socket?.remoteAddress;
  return ipKeyGenerator(ip, ipv6Subnet);
}

/**
 * Creates the avatar upload rate limiter middleware.
 * - Keyed by authenticated session userId (falling back to normalized client IP).
 * - Applies only to POST requests.
 */
export function createAvatarUploadLimiter(options?: SingleUploadRateLimitOptions): RateLimitRequestHandler {
  const windowMs = parsePositiveInt(
    options?.windowMs ?? process.env.RATE_LIMIT_AVATAR_UPLOAD_WINDOW_MS,
    DEFAULT_AVATAR_UPLOAD_WINDOW_MS,
  );
  const max = parsePositiveInt(
    options?.max ?? process.env.RATE_LIMIT_AVATAR_UPLOAD_MAX,
    DEFAULT_AVATAR_UPLOAD_MAX,
  );

  return rateLimit({
    windowMs,
    max,
    skip: (req: Request) => req.method !== "POST",
    keyGenerator: (req: Request) => {
      const userId = (req.session as any)?.userId;
      if (userId) {
        return `avatar-upload:user:${userId}`;
      }
      return `avatar-upload:ip:${getClientIp(req)}`;
    },
    standardHeaders: true,
    legacyHeaders: false,
    message: {
      statusCode: 429,
      message: "Too many avatar upload attempts. Please try again later.",
    },
    validate: {
      xForwardedForHeader: false,
      default: true,
    },
  });
}

/**
 * Creates the public attendee identity card upload rate limiter middleware.
 * - Keyed by normalized client IP.
 * - Applies only to POST requests.
 */
export function createIdCardUploadLimiter(options?: SingleUploadRateLimitOptions): RateLimitRequestHandler {
  const windowMs = parsePositiveInt(
    options?.windowMs ?? process.env.RATE_LIMIT_ID_CARD_UPLOAD_WINDOW_MS,
    DEFAULT_ID_CARD_UPLOAD_WINDOW_MS,
  );
  const max = parsePositiveInt(
    options?.max ?? process.env.RATE_LIMIT_ID_CARD_UPLOAD_MAX,
    DEFAULT_ID_CARD_UPLOAD_MAX,
  );

  return rateLimit({
    windowMs,
    max,
    skip: (req: Request) => req.method !== "POST",
    keyGenerator: (req: Request) => {
      return `id-card-upload:ip:${getClientIp(req)}`;
    },
    standardHeaders: true,
    legacyHeaders: false,
    message: {
      statusCode: 429,
      message: "Too many identity card upload attempts. Please try again later.",
    },
    validate: {
      xForwardedForHeader: false,
      default: true,
    },
  });
}

/**
 * Creates the admin email asset upload rate limiter middleware.
 * - Keyed by authenticated session userId (falling back to normalized client IP).
 * - Applies only to POST requests.
 */
export function createEmailAssetUploadLimiter(options?: SingleUploadRateLimitOptions): RateLimitRequestHandler {
  const windowMs = parsePositiveInt(
    options?.windowMs ?? process.env.RATE_LIMIT_EMAIL_ASSET_UPLOAD_WINDOW_MS,
    DEFAULT_EMAIL_ASSET_UPLOAD_WINDOW_MS,
  );
  const max = parsePositiveInt(
    options?.max ?? process.env.RATE_LIMIT_EMAIL_ASSET_UPLOAD_MAX,
    DEFAULT_EMAIL_ASSET_UPLOAD_MAX,
  );

  return rateLimit({
    windowMs,
    max,
    skip: (req: Request) => req.method !== "POST",
    keyGenerator: (req: Request) => {
      const userId = (req.session as any)?.userId;
      if (userId) {
        return `email-asset-upload:user:${userId}`;
      }
      return `email-asset-upload:ip:${getClientIp(req)}`;
    },
    standardHeaders: true,
    legacyHeaders: false,
    message: {
      statusCode: 429,
      message: "Too many email asset upload attempts. Please try again later.",
    },
    validate: {
      xForwardedForHeader: false,
      default: true,
    },
  });
}

/**
 * Factory creating all three production upload rate limiters.
 */
export function createUploadRateLimiters(config?: UploadRateLimitConfig): UploadRateLimiters {
  return {
    avatarLimiter: createAvatarUploadLimiter(config?.avatar),
    idCardLimiter: createIdCardUploadLimiter(config?.idCard),
    emailAssetLimiter: createEmailAssetUploadLimiter(config?.emailAsset),
  };
}

/**
 * Registers upload rate limiters onto an Express/NestJS application.
 */
export function registerUploadRateLimiters(app: any, limiters: UploadRateLimiters): void {
  app.use("/api/v1/profile/avatar", limiters.avatarLimiter);
  app.use("/api/v1/events/upload-id-card", limiters.idCardLimiter);
  app.use("/api/v1/admin/emails/assets", limiters.emailAssetLimiter);
}
