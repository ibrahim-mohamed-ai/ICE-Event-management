import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from "@nestjs/common";
import { StorageService } from "../storage/storage.service";

export const MAX_DRIVE_IMAGE_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB
const MAX_REDIRECTS = 5;
const REQUEST_TIMEOUT_MS = 15_000;

@Injectable()
export class GoogleDriveImageService {
  private readonly logger = new Logger(GoogleDriveImageService.name);

  constructor(private readonly storage: StorageService) {}

  /**
   * Safely extracts and validates a Google Drive file ID from a user-supplied sharing link.
   * Enforces HTTPS, allowed Google hosts, and safe alphanumeric file ID formats.
   */
  extractFileId(rawUrl: string): string {
    if (!rawUrl || typeof rawUrl !== "string") {
      throw new BadRequestException("Please provide a valid Google Drive sharing URL.");
    }

    const trimmed = rawUrl.trim();
    let parsed: URL;
    try {
      parsed = new URL(trimmed);
    } catch {
      throw new BadRequestException("Invalid URL format. Please provide a full Google Drive sharing link.");
    }

    if (parsed.protocol !== "https:") {
      throw new BadRequestException("Only secure HTTPS Google Drive links are supported.");
    }

    if (parsed.username || parsed.password) {
      throw new BadRequestException("URLs containing user credentials are not allowed.");
    }

    if (parsed.port && parsed.port !== "443") {
      throw new BadRequestException("Invalid port in Google Drive URL.");
    }

    const hostname = parsed.hostname.toLowerCase();
    const allowedHosts = [
      "drive.google.com",
      "docs.google.com",
      "drive.usercontent.google.com",
    ];

    if (!allowedHosts.includes(hostname)) {
      throw new BadRequestException("Unsupported host. URL must be a Google Drive link (e.g. drive.google.com).");
    }

    let fileId: string | null = null;

    // Pattern 1: /file/d/{fileId}
    const fileDMatch = parsed.pathname.match(/\/file\/d\/([a-zA-Z0-9_-]{10,100})/i);
    if (fileDMatch) {
      fileId = fileDMatch[1];
    }

    // Pattern 2: Query param ?id={fileId}
    if (!fileId && parsed.searchParams.has("id")) {
      const queryId = parsed.searchParams.get("id");
      if (queryId && /^[a-zA-Z0-9_-]{10,100}$/.test(queryId)) {
        fileId = queryId;
      }
    }

    // Pattern 3: /d/{fileId}
    if (!fileId) {
      const dMatch = parsed.pathname.match(/\/d\/([a-zA-Z0-9_-]{10,100})/i);
      if (dMatch) {
        fileId = dMatch[1];
      }
    }

    if (!fileId || !/^[a-zA-Z0-9_-]{10,100}$/.test(fileId)) {
      throw new BadRequestException(
        "Could not extract a valid Google Drive file ID from the provided link. Ensure you copied a standard sharing URL.",
      );
    }

    return fileId;
  }

  /**
   * Validates whether a redirect hostname belongs to an authorized Google Drive / content domain.
   */
  private isAllowedRedirectHost(hostname: string): boolean {
    const lower = hostname.toLowerCase();
    if (
      lower === "drive.google.com" ||
      lower === "docs.google.com" ||
      lower === "drive.usercontent.google.com"
    ) {
      return true;
    }

    // Allow Google User Content CDN subdomains (e.g. doc-*.googleusercontent.com, lh3.googleusercontent.com)
    if (
      /^[a-zA-Z0-9.-]+\.googleusercontent\.com$/.test(lower) ||
      /^[a-zA-Z0-9-]+-googleusercontent\.com$/.test(lower)
    ) {
      return true;
    }

    return false;
  }

  /**
   * Validates file buffer magic bytes for PNG, JPEG, and WebP formats.
   */
  validateImageMagicBytes(bytes: Buffer): {
    isValid: boolean;
    mimeType: string;
    extension: string;
  } {
    if (!bytes || bytes.length < 12) {
      return { isValid: false, mimeType: "", extension: "" };
    }

    const isPng =
      bytes.length >= 8 &&
      bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4e &&
      bytes[3] === 0x47 &&
      bytes[4] === 0x0d &&
      bytes[5] === 0x0a &&
      bytes[6] === 0x1a &&
      bytes[7] === 0x0a;

    const isJpeg =
      bytes.length >= 3 &&
      bytes[0] === 0xff &&
      bytes[1] === 0xd8 &&
      bytes[2] === 0xff;

    const isWebp =
      bytes.length >= 12 &&
      bytes.toString("ascii", 0, 4) === "RIFF" &&
      bytes.toString("ascii", 8, 12) === "WEBP";

    if (isPng) return { isValid: true, mimeType: "image/png", extension: ".png" };
    if (isJpeg) return { isValid: true, mimeType: "image/jpeg", extension: ".jpg" };
    if (isWebp) return { isValid: true, mimeType: "image/webp", extension: ".webp" };

    return { isValid: false, mimeType: "", extension: "" };
  }

  /**
   * Fetches public image bytes from Google Drive with strict SSRF protection,
   * size limits, redirect controls, and format validation.
   */
  async fetchPublicDriveImage(fileId: string): Promise<{
    buffer: Buffer;
    mimeType: string;
    extension: string;
    size: number;
  }> {
    // Attempt download endpoints in sequence: direct usercontent endpoint first, then uc endpoint
    const candidateUrls = [
      `https://drive.usercontent.google.com/download?id=${encodeURIComponent(fileId)}&export=download`,
      `https://drive.google.com/uc?export=download&id=${encodeURIComponent(fileId)}`,
      `https://lh3.googleusercontent.com/d/${encodeURIComponent(fileId)}`,
    ];

    let lastError: Error | null = null;

    for (const startUrl of candidateUrls) {
      try {
        const result = await this.downloadWithRedirects(startUrl);
        if (result) {
          return result;
        }
      } catch (err: any) {
        lastError = err;
        // If the error is an explicit validation failure (e.g. private file, SSRF redirect, size limit, invalid magic bytes, HTML response),
        // fail immediately without trying alternate candidate endpoints.
        if (err instanceof BadRequestException) {
          throw err;
        }
      }
    }

    if (lastError) {
      throw lastError;
    }

    throw new BadRequestException(
      "Could not retrieve image from Google Drive. Please ensure the file sharing is set to 'Anyone with the link'.",
    );
  }

  private async downloadWithRedirects(initialUrl: string): Promise<{
    buffer: Buffer;
    mimeType: string;
    extension: string;
    size: number;
  }> {
    let currentUrl = initialUrl;
    let redirectCount = 0;

    while (redirectCount <= MAX_REDIRECTS) {
      let parsedUrl: URL;
      try {
        parsedUrl = new URL(currentUrl);
      } catch {
        throw new BadRequestException("Invalid Google Drive redirect destination.");
      }

      if (parsedUrl.protocol !== "https:") {
        throw new BadRequestException("Insecure protocol in Google Drive redirect.");
      }

      const host = parsedUrl.hostname.toLowerCase();

      // Check if redirected to Google Accounts login (private file)
      if (
        host === "accounts.google.com" ||
        parsedUrl.pathname.includes("ServiceLogin") ||
        parsedUrl.pathname.includes("signin")
      ) {
        throw new BadRequestException(
          "This Google Drive file is private or restricted. Please set file sharing to 'Anyone with the link' and try again.",
        );
      }

      if (!this.isAllowedRedirectHost(host)) {
        throw new BadRequestException("Disallowed redirect destination from Google Drive.");
      }

      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

      let response: globalThis.Response;
      try {
        response = await fetch(currentUrl, {
          method: "GET",
          redirect: "manual",
          signal: controller.signal,
          headers: {
            "User-Agent":
              "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36",
            Accept: "image/png,image/jpeg,image/webp,image/*,*/*;q=0.8",
          },
        });
      } catch (err: any) {
        clearTimeout(timeout);
        if (err.name === "AbortError" || err.name === "TimeoutError") {
          throw new BadRequestException("Google Drive request timed out after 15 seconds.");
        }
        throw new BadRequestException(`Failed to connect to Google Drive: ${err.message}`);
      } finally {
        clearTimeout(timeout);
      }

      // Handle 3xx Redirects
      if ([301, 302, 303, 307, 308].includes(response.status)) {
        const location = response.headers.get("location");
        if (!location) {
          throw new BadRequestException("Google Drive redirect missing Location header.");
        }
        currentUrl = new URL(location, currentUrl).toString();
        redirectCount++;
        continue;
      }

      if (response.status === 404) {
        throw new NotFoundException("Google Drive file not found. Please verify the sharing URL.");
      }

      if (response.status === 403) {
        throw new BadRequestException(
          "Access denied by Google Drive. Please ensure file sharing is set to 'Anyone with the link'.",
        );
      }

      if (response.status !== 200) {
        throw new BadRequestException(
          `Google Drive returned an error status (${response.status}). Ensure the file is shared publicly.`,
        );
      }

      // Check Content-Length header upfront if present
      const contentLengthHeader = response.headers.get("content-length");
      if (contentLengthHeader) {
        const declaredSize = parseInt(contentLengthHeader, 10);
        if (!isNaN(declaredSize) && declaredSize > MAX_DRIVE_IMAGE_SIZE_BYTES) {
          throw new BadRequestException(
            "The Google Drive file exceeds the maximum allowed size of 10 MB.",
          );
        }
      }

      // Check Content-Type header
      const contentTypeHeader = (response.headers.get("content-type") || "").toLowerCase();
      if (contentTypeHeader.startsWith("text/html") || contentTypeHeader.startsWith("text/")) {
        throw new BadRequestException(
          "Google Drive returned a web page instead of an image. Ensure the file is a public image and shared with 'Anyone with the link'.",
        );
      }

      // Stream response body and enforce byte limit
      if (!response.body) {
        throw new BadRequestException("Empty response received from Google Drive.");
      }

      const reader = response.body.getReader();
      const chunks: Uint8Array[] = [];
      let totalBytes = 0;

      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value) {
            totalBytes += value.length;
            if (totalBytes > MAX_DRIVE_IMAGE_SIZE_BYTES) {
              await reader.cancel();
              throw new BadRequestException(
                "The Google Drive file exceeds the maximum allowed size of 10 MB.",
              );
            }
            chunks.push(value);
          }
        }
      } catch (err) {
        await reader.cancel().catch(() => undefined);
        throw err;
      }

      const buffer = Buffer.concat(chunks);
      if (buffer.length === 0) {
        throw new BadRequestException("Empty file received from Google Drive.");
      }

      // Verify actual image format via magic bytes
      const { isValid, mimeType, extension } = this.validateImageMagicBytes(buffer);
      if (!isValid) {
        throw new BadRequestException(
          "The Google Drive file is not a valid PNG, JPEG, or WebP image.",
        );
      }

      return {
        buffer,
        mimeType,
        extension,
        size: buffer.length,
      };
    }

    throw new BadRequestException("Too many redirects while retrieving file from Google Drive.");
  }

  /**
   * Imports a public Google Drive image, validates it, and stores it in the
   * existing event-theme asset storage pipeline.
   */
  async importAndStore(
    eventId: string,
    rawDriveUrl: string,
  ): Promise<{ url: string; mimeType: string; size: number }> {
    if (!this.storage) {
      throw new ServiceUnavailableException("Event theme image storage is unavailable.");
    }

    const fileId = this.extractFileId(rawDriveUrl);
    this.logger.log(`Importing Google Drive asset (fileId: ${fileId}) for event ${eventId}`);

    const { buffer, mimeType, extension, size } = await this.fetchPublicDriveImage(fileId);

    const stored = await this.storage.uploadBuffer({
      buffer,
      originalName: `event-theme${extension}`,
      mimeType,
      category: "event-theme-assets",
    });

    const token = this.storage.toPublicToken(stored.storageKey, `event-theme${extension}`);
    const publicUrl = `/api/v1/events/theme-assets/${token}`;

    this.logger.log(
      `Google Drive asset successfully imported for event ${eventId} -> ${publicUrl} (${size} bytes, ${mimeType})`,
    );

    return {
      url: publicUrl,
      mimeType,
      size: stored.size,
    };
  }
}
