import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { PrismaService } from "../../database/prisma.service";
import { AuditService } from "../../audit/audit.service";
import { StorageService } from "../../storage/storage.service";

@Injectable()
export class IdentityDocumentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly storage: StorageService,
  ) {}

  private matchesMagic(buffer: Buffer, mime: string): boolean {
    if (!buffer || buffer.length < 12) return false;
    if (mime === "image/png") {
      return (
        buffer[0] === 0x89 &&
        buffer[1] === 0x50 &&
        buffer[2] === 0x4e &&
        buffer[3] === 0x47
      );
    }
    if (mime === "image/jpeg") {
      return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
    }
    if (mime === "image/webp") {
      return (
        buffer.subarray(0, 4).toString("ascii") === "RIFF" &&
        buffer.subarray(8, 12).toString("ascii") === "WEBP"
      );
    }
    return false;
  }

  async saveIdCardFile(
    file: {
      buffer: Buffer;
      originalname: string;
      mimetype: string;
      size: number;
    },
  ): Promise<{ storageKey: string; originalFilename: string; mimeType: string }> {
    if (!file || !file.buffer) {
      throw new BadRequestException("Identity card file is required.");
    }

    const MAX_SIZE = 5 * 1024 * 1024; // 5MB
    if (file.size > MAX_SIZE || file.buffer.length > MAX_SIZE) {
      throw new BadRequestException("Identity card file size exceeds maximum limit of 5MB.");
    }

    const mime = String(file.mimetype || "").toLowerCase().trim();
    const ALLOWED_MIMES = new Map<string, string>([
      ["image/jpeg", ".jpg"],
      ["image/png", ".png"],
      ["image/webp", ".webp"],
    ]);

    const ext = ALLOWED_MIMES.get(mime);
    if (!ext) {
      throw new BadRequestException(
        "Invalid file format. Only JPEG, PNG, and WEBP identity card images are allowed.",
      );
    }

    if (!this.matchesMagic(file.buffer, mime)) {
      throw new BadRequestException(
        "File content signature does not match its declared image format. Arbitrary or executable files are strictly prohibited.",
      );
    }

    const stored = await this.storage.uploadBuffer({
      buffer: file.buffer,
      originalName: `identity-card${ext}`,
      mimeType: mime,
      category: "identity-cards",
    });

    return {
      storageKey: stored.storageKey,
      originalFilename: String(file.originalname || "identity-card").split(/[\\/]/).pop().slice(0, 191),
      mimeType: mime,
    };
  }

  async getIdCardFileForSubmission(submissionId: string, staffUser: { id: string; name: string }) {
    const submission = await this.prisma.eventSubmission.findUnique({
      where: { id: submissionId },
      select: {
        id: true,
        eventId: true,
        fullName: true,
        idCardStorageKey: true,
        idCardMimeType: true,
        idCardOriginalName: true,
      },
    });

    if (!submission) {
      throw new NotFoundException(`Submission not found: ${submissionId}`);
    }
    if (!submission.idCardStorageKey) {
      throw new NotFoundException(`No identity card image on file for submission: ${submissionId}`);
    }

    const storedFile = await this.storage.readBuffer(
      submission.idCardStorageKey,
      "identity-cards",
      submission.idCardMimeType || "image/jpeg",
    );

    // Audit identity-document access
    await this.audit.logAction({
      actorId: staffUser.id,
      actor: staffUser.name || "Staff",
      action: "event.submission.id_card_access",
      target: `EventSubmission:${submission.id}`,
      metadata: JSON.stringify({
        eventId: submission.eventId,
        attendeeName: submission.fullName,
      }),
    });

    return {
      buffer: storedFile.buffer,
      mimeType: submission.idCardMimeType || storedFile.mimeType || "image/jpeg",
      originalFilename: String(submission.idCardOriginalName || "identity-card.jpg").split(/[\\/]/).pop(),
    };
  }
}
