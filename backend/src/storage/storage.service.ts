import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import { randomUUID } from "node:crypto";

export type StorageCategory = "avatars" | "email-assets" | "identity-cards" | string;

export interface UploadBufferInput {
  buffer: Buffer;
  originalName: string;
  mimeType: string;
  category: StorageCategory;
}

export interface StoredObject {
  storageKey: string;
  provider: "local" | "google-drive";
  fileId?: string;
  size: number;
  mimeType: string;
}

export interface DownloadedObject {
  buffer: Buffer;
  mimeType: string;
  size: number;
  fileName?: string;
}

/**
 * Unified storage adapter for every user-uploaded file in the application.
 * Files stored in Drive stay private; reads are proxied through authorized API routes.
 * Local keys remain readable so existing uploads can be migrated without downtime.
 */
@Injectable()
export class StorageService {
  private readonly logger = new Logger(StorageService.name);
  private readonly localRoot: string;
  private accessToken: string | null = null;
  private accessTokenExpiresAt = 0;
  private accessTokenRequest: Promise<string> | null = null;
  private rootFolderPromise: Promise<string> | null = null;
  private readonly categoryFolderPromises = new Map<string, Promise<string>>();

  constructor(private readonly config: ConfigService) {
    this.localRoot = path.resolve(
      process.cwd(),
      this.config.get<string>("storage.localRoot", "uploads"),
    );
  }

  getProvider(): "local" | "google-drive" {
    const provider = String(this.config.get<string>("storage.provider", "local")).toLowerCase();
    if (provider === "local" || provider === "google-drive") return provider;
    throw new ServiceUnavailableException(`Unsupported file storage provider: ${provider}`);
  }

  isGoogleDriveKey(storageKey: string | null | undefined): boolean {
    return typeof storageKey === "string" && storageKey.startsWith("gdrive:");
  }

  getDriveFileId(storageKey: string): string {
    if (!this.isGoogleDriveKey(storageKey)) throw new Error("Storage key is not a Google Drive key.");
    const id = storageKey.slice("gdrive:".length);
    if (!/^[A-Za-z0-9_-]+$/.test(id)) throw new NotFoundException("Invalid stored file reference.");
    return id;
  }

  /** Creates an opaque, non-secret route token suitable for a public avatar proxy URL. */
  toPublicToken(storageKey: string, originalName = ""): string {
    if (this.isGoogleDriveKey(storageKey)) {
      const extension = this.safeExtension(originalName);
      return `gdrive--${this.getDriveFileId(storageKey)}${extension}`;
    }
    if (!this.isSafeLocalKey(storageKey)) throw new NotFoundException("Invalid stored file reference.");
    return storageKey;
  }

  /** Converts a public avatar route token back to the provider-neutral storage key. */
  fromPublicToken(token: string): string {
    if (token.startsWith("gdrive--")) {
      const match = token.match(/^gdrive--([A-Za-z0-9_-]+)(?:\.(?:png|jpg|jpeg|webp))?$/i);
      if (!match) throw new NotFoundException("Avatar not found.");
      return `gdrive:${match[1]}`;
    }
    if (!this.isSafeLocalKey(token)) throw new NotFoundException("Avatar not found.");
    return token;
  }

  async uploadBuffer(input: UploadBufferInput): Promise<StoredObject> {
    if (!input?.buffer || !Buffer.isBuffer(input.buffer) || input.buffer.length === 0) {
      throw new ServiceUnavailableException("Cannot store an empty file.");
    }
    const category = this.sanitizeCategory(input.category);
    const mimeType = String(input.mimeType || "application/octet-stream").split(";")[0].trim().toLowerCase();
    if (!/^[a-z0-9][a-z0-9!#$&^_.+-]*\/[a-z0-9][a-z0-9!#$&^_.+-]*$/.test(mimeType)) {
      throw new BadRequestException("Invalid file content type.");
    }
    const ext = this.safeExtension(input.originalName);
    const generatedName = `${randomUUID()}${ext}`;

    if (this.getProvider() === "google-drive") {
      const uploaded = await this.uploadToGoogleDrive(input.buffer, generatedName, mimeType, category);
      return {
        storageKey: `gdrive:${uploaded.id}`,
        provider: "google-drive",
        fileId: uploaded.id,
        size: input.buffer.length,
        mimeType,
      };
    }

    const destinationDir = this.localCategoryRoot(category);
    await fs.mkdir(destinationDir, { recursive: true });
    await fs.writeFile(path.join(destinationDir, generatedName), input.buffer, { flag: "wx" });
    return {
      storageKey: generatedName,
      provider: "local",
      size: input.buffer.length,
      mimeType,
    };
  }

  async readBuffer(storageKey: string, category: StorageCategory, fallbackMimeType = "application/octet-stream"): Promise<DownloadedObject> {
    if (this.isGoogleDriveKey(storageKey)) {
      return this.downloadFromGoogleDrive(this.getDriveFileId(storageKey), fallbackMimeType);
    }

    const localPath = this.localFilePath(storageKey, category);
    try {
      const buffer = await fs.readFile(localPath);
      return { buffer, mimeType: fallbackMimeType, size: buffer.length, fileName: path.basename(localPath) };
    } catch (error: any) {
      if (error?.code === "ENOENT") throw new NotFoundException("Stored file was not found.");
      throw error;
    }
  }

  async delete(storageKey: string, category: StorageCategory): Promise<void> {
    if (this.isGoogleDriveKey(storageKey)) {
      await this.deleteFromGoogleDrive(this.getDriveFileId(storageKey));
      return;
    }
    await fs.rm(this.localFilePath(storageKey, category), { force: true });
  }

  /** Local file reader used by the migration tool; never called for Drive keys. */
  async readLegacyLocalFile(storageKey: string, category: StorageCategory): Promise<Buffer> {
    if (this.isGoogleDriveKey(storageKey)) throw new Error("Expected a legacy local storage key.");
    return fs.readFile(this.localFilePath(storageKey, category));
  }

  /**
   * Used by migration tooling to remove a local copy only after the database reference
   * has been updated and the remote file checksum has been verified.
   */
  async deleteLegacyLocalFile(storageKey: string, category: StorageCategory): Promise<void> {
    if (this.isGoogleDriveKey(storageKey)) throw new Error("Refusing to delete a Drive key as a local file.");
    await fs.rm(this.localFilePath(storageKey, category), { force: true });
  }

  private sanitizeCategory(category: string): string {
    const value = String(category || "general").trim().toLowerCase();
    if (!/^[a-z0-9_-]{1,80}$/.test(value)) throw new Error("Invalid storage category.");
    return value;
  }

  private safeExtension(originalName: string): string {
    const ext = path.extname(path.basename(String(originalName || ""))).toLowerCase();
    return /^\.[a-z0-9]{1,12}$/.test(ext) ? ext : "";
  }

  private isSafeLocalKey(storageKey: string): boolean {
    return typeof storageKey === "string" && storageKey.length > 0 &&
      storageKey === path.basename(storageKey) && !storageKey.includes("..") &&
      /^[A-Za-z0-9_.-]{1,255}$/.test(storageKey);
  }

  private localCategoryRoot(category: StorageCategory): string {
    const categoryName = this.sanitizeCategory(category);
    if (categoryName === "email-assets") {
      return path.resolve(process.cwd(), this.config.get<string>("email.attachmentDir", path.join(this.localRoot, "email-assets")));
    }
    if (categoryName === "identity-cards") {
      return path.resolve(process.cwd(), this.config.get<string>("storage.legacyIdentityDocsDir", path.join(this.localRoot, "identity-cards")));
    }
    return path.resolve(this.localRoot, categoryName);
  }

  private localFilePath(storageKey: string, category: StorageCategory): string {
    if (!this.isSafeLocalKey(storageKey)) throw new NotFoundException("Invalid stored file reference.");
    const root = this.localCategoryRoot(category);
    const target = path.resolve(root, storageKey);
    if (!target.startsWith(`${root}${path.sep}`)) throw new NotFoundException("Invalid stored file reference.");
    return target;
  }

  private googleConfig() {
    const clientId = this.config.get<string>("storage.googleDrive.clientId");
    const clientSecret = this.config.get<string>("storage.googleDrive.clientSecret");
    const refreshToken = this.config.get<string>("storage.googleDrive.refreshToken");
    if (!clientId || !clientSecret || !refreshToken) {
      throw new ServiceUnavailableException(
        "Google Drive storage is enabled but OAuth credentials are incomplete. Configure GOOGLE_DRIVE_CLIENT_ID, GOOGLE_DRIVE_CLIENT_SECRET, and GOOGLE_DRIVE_REFRESH_TOKEN.",
      );
    }
    return { clientId, clientSecret, refreshToken };
  }

  private async getAccessToken(): Promise<string> {
    if (this.accessToken && Date.now() < this.accessTokenExpiresAt - 60_000) return this.accessToken;
    if (this.accessTokenRequest) return this.accessTokenRequest;

    this.accessTokenRequest = (async () => {
      const { clientId, clientSecret, refreshToken } = this.googleConfig();
      const body = new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        refresh_token: refreshToken,
        grant_type: "refresh_token",
      });
      let response: Response;
      try {
        response = await fetch("https://oauth2.googleapis.com/token", {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body,
          signal: AbortSignal.timeout(30_000),
        });
      } catch {
        throw new ServiceUnavailableException("Could not connect to Google OAuth to refresh the storage token.");
      }
      const payload: any = await response.json().catch(() => ({}));
      if (!response.ok || !payload.access_token) {
        this.logger.error(`Google Drive token refresh failed (HTTP ${response.status}).`);
        throw new ServiceUnavailableException("Google Drive authorization failed. Re-authorize the storage account.");
      }
      this.accessToken = String(payload.access_token);
      this.accessTokenExpiresAt = Date.now() + Math.max(60, Number(payload.expires_in || 3600)) * 1000;
      return this.accessToken;
    })().finally(() => { this.accessTokenRequest = null; });

    return this.accessTokenRequest;
  }

  private async driveRequest(url: string, init: RequestInit = {}): Promise<Response> {
    const token = await this.getAccessToken();
    let response: Response;
    try {
      response = await fetch(url, {
        ...init,
        headers: { ...(init.headers as Record<string, string> || {}), Authorization: `Bearer ${token}` },
        signal: init.signal || AbortSignal.timeout(30_000),
      });
    } catch {
      throw new ServiceUnavailableException("Google Drive is temporarily unreachable.");
    }
    if (!response.ok) {
      const status = response.status;
      const body = await response.text().catch(() => "");
      // Avoid returning Google error bodies because they can contain internal details.
      this.logger.error(`Google Drive API request failed (HTTP ${status}).${body ? " Error body omitted from client response." : ""}`);
      if (status === 404) throw new NotFoundException("Stored file was not found in Google Drive.");
      if (status === 401 || status === 403) throw new ServiceUnavailableException("Google Drive denied the storage request. Check account authorization and folder access.");
      throw new ServiceUnavailableException(`Google Drive request failed (HTTP ${status}).`);
    }
    return response;
  }

  private escapeDriveQuery(value: string): string {
    return value.replace(/\\/g, "\\\\").replace(/'/g, "\\'");
  }

  private async listFolder(name: string, parentId?: string): Promise<string | null> {
    const clauses = [
      `name = '${this.escapeDriveQuery(name)}'`,
      "mimeType = 'application/vnd.google-apps.folder'",
      "trashed = false",
    ];
    if (parentId) clauses.push(`'${this.escapeDriveQuery(parentId)}' in parents`);
    else clauses.push("'root' in parents");
    const url = `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(clauses.join(" and "))}&pageSize=100&orderBy=createdTime&fields=files(id,name,mimeType)`;
    const response = await this.driveRequest(url, { method: "GET" });
    const result: any = await response.json();
    return result.files?.[0]?.id ? String(result.files[0].id) : null;
  }

  private async createFolder(name: string, parentId?: string): Promise<string> {
    const response = await this.driveRequest("https://www.googleapis.com/drive/v3/files?fields=id,name,mimeType", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name,
        mimeType: "application/vnd.google-apps.folder",
        ...(parentId ? { parents: [parentId] } : {}),
      }),
    });
    const result: any = await response.json();
    if (!result.id) throw new ServiceUnavailableException("Google Drive did not return a folder ID.");
    return String(result.id);
  }

  private async getRootFolderId(): Promise<string> {
    const configured = this.config.get<string>("storage.googleDrive.rootFolderId");
    if (configured) return configured;
    if (!this.rootFolderPromise) {
      this.rootFolderPromise = (async () => {
        const name = this.config.get<string>("storage.googleDrive.rootFolderName", "ICPC OUST Community Uploads");
        return (await this.listFolder(name)) || this.createFolder(name);
      })().catch((error) => {
        this.rootFolderPromise = null;
        throw error;
      });
    }
    return this.rootFolderPromise;
  }

  private async getCategoryFolderId(category: string): Promise<string> {
    const safeCategory = this.sanitizeCategory(category);
    let pending = this.categoryFolderPromises.get(safeCategory);
    if (!pending) {
      pending = (async () => {
        const rootId = await this.getRootFolderId();
        return (await this.listFolder(safeCategory, rootId)) || this.createFolder(safeCategory, rootId);
      })();
      this.categoryFolderPromises.set(safeCategory, pending);
      pending.catch(() => this.categoryFolderPromises.delete(safeCategory));
    }
    return pending;
  }

  private async uploadToGoogleDrive(buffer: Buffer, generatedName: string, mimeType: string, category: string): Promise<{ id: string }> {
    const folderId = await this.getCategoryFolderId(category);
    const metadata = {
      name: generatedName,
      mimeType,
      parents: [folderId],
    };

    // Resumable uploads support files larger than the 5 MB multipart-upload guidance
    // and are more resilient to network interruptions as new upload types are added.
    const initResponse = await this.driveRequest(
      "https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id,name,mimeType,size",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json; charset=UTF-8",
          "X-Upload-Content-Type": mimeType,
          "X-Upload-Content-Length": String(buffer.length),
        },
        body: JSON.stringify(metadata),
      },
    );
    const uploadUrl = initResponse.headers.get("location");
    if (!uploadUrl) {
      throw new ServiceUnavailableException("Google Drive did not provide a resumable upload URL.");
    }
    let sessionUrl: URL;
    try { sessionUrl = new URL(uploadUrl); } catch {
      throw new ServiceUnavailableException("Google Drive provided an invalid resumable upload URL.");
    }
    if (sessionUrl.protocol !== "https:" || sessionUrl.hostname !== "www.googleapis.com") {
      throw new ServiceUnavailableException("Google Drive provided an untrusted resumable upload URL.");
    }

    // The resumable session URL is issued by Google. Do not log it because it acts
    // as a temporary upload capability.
    const uploadTimeoutMs = Math.min(
      15 * 60 * 1000,
      Math.max(120_000, Math.ceil(buffer.length / (1024 * 1024)) * 2_000),
    );
    const finalResponse = await this.driveRequest(uploadUrl, {
      method: "PUT",
      headers: { "Content-Type": mimeType },
      body: buffer as unknown as BodyInit,
      signal: AbortSignal.timeout(uploadTimeoutMs),
    });
    const result: any = await finalResponse.json().catch(() => ({}));
    if (!result.id) throw new ServiceUnavailableException("Google Drive upload completed without returning a file ID.");
    return { id: String(result.id) };
  }

  private async downloadFromGoogleDrive(fileId: string, fallbackMimeType: string): Promise<DownloadedObject> {
    const response = await this.driveRequest(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`,
      { method: "GET" },
    );
    const buffer = Buffer.from(await response.arrayBuffer());
    const remoteMimeType = response.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase();
    return {
      buffer,
      size: buffer.length,
      mimeType: !remoteMimeType || remoteMimeType === "application/octet-stream"
        ? fallbackMimeType
        : remoteMimeType,
    };
  }

  private async deleteFromGoogleDrive(fileId: string): Promise<void> {
    const response = await this.driveRequest(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}`,
      { method: "DELETE" },
    );
    // A successful Google Drive DELETE normally returns 204 with no response body.
    await response.body?.cancel().catch(() => undefined);
  }
}
