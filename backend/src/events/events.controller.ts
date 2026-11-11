import {
  Controller,
  Get,
  Post,
  Patch,
  Put,
  Delete,
  Param,
  Body,
  Query,
  Res,
  HttpCode,
  HttpStatus,
  UseInterceptors,
  UploadedFile,
  BadRequestException,
  ServiceUnavailableException,
} from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import { ApiTags, ApiOperation, ApiConsumes } from "@nestjs/swagger";
import { Response } from "express";
import { EventsService } from "./events.service";
import { IdentityDocumentsService } from "./documents/identity-documents.service";
import { StorageService } from "../storage/storage.service";
import { RequireAnyPermission, RequirePermission } from "../common/decorators/require-permission.decorator";
import { Public } from "../common/decorators/public.decorator";
import { CurrentUser } from "../common/decorators/current-user.decorator";
import { EventStatus, EventSubmissionStatus, EventTicketStatus, EventTicketSource, EventNotificationStatus, EventNotificationType } from "@prisma/client";
import { CreateEventDto } from "./dto/create-event.dto";
import { UpdateEventDto } from "./dto/update-event.dto";
import { UpdateEventFormDto } from "./dto/event-form.dto";
import { SubmitEventFormDto } from "./dto/submit-event-form.dto";
import { ReviewSubmissionDto } from "./dto/review-submission.dto";
import { CreateCustomInvitationDto } from "./dto/custom-invitation.dto";
import { BulkInvitationAudienceDto } from "./dto/bulk-invitation.dto";
import { CheckInDto } from "./dto/check-in.dto";
import { UpdateEventEmailSettingsDto, PreviewEventEmailDto } from "./dto/event-email-settings.dto";
import { ImportDriveAssetDto } from "./dto/import-drive-asset.dto";
import { GoogleDriveImageService } from "./google-drive-image.service";

@ApiTags("Events & Ticketing")
@Controller("events")
export class EventsController {
  constructor(
    private readonly eventsService: EventsService,
    private readonly identityDocs: IdentityDocumentsService,
    private readonly storage: StorageService,
    private readonly googleDriveImages: GoogleDriveImageService,
  ) {}

  // ==========================================
  // PUBLIC ROUTES
  // ==========================================

  @Public()
  @Get("active-countdown")
  @ApiOperation({ summary: "Get sanitized public countdown details for active upcoming event" })
  async getActiveCountdown() {
    const data = await this.eventsService.getActiveCountdown();
    return { data };
  }

  @Public()
  @Get("theme-assets/:filename")
  @ApiOperation({ summary: "Serve an image used by a public event theme" })
  async getEventThemeAsset(@Param("filename") filename: string, @Res() res: Response) {
    const isDriveToken = /^gdrive--[A-Za-z0-9_-]+\.(?:png|jpe?g|webp)$/i.test(filename);
    const isLocalToken = /^[a-f0-9-]{36}\.(?:png|jpe?g|webp)$/i.test(filename);
    if (!isDriveToken && !isLocalToken) throw new BadRequestException("Invalid event theme image reference.");

    const storageKey = this.storage.fromPublicToken(filename);
    const extension = filename.match(/\.(png|jpe?g|webp)$/i)?.[1]?.toLowerCase();
    const fallbackMime = extension === "png" ? "image/png" : extension === "webp" ? "image/webp" : "image/jpeg";
    const stored = await this.storage.readBuffer(storageKey, "event-theme-assets", fallbackMime);
    if (!["image/png", "image/jpeg", "image/webp"].includes(String(stored.mimeType || fallbackMime).toLowerCase())) {
      throw new BadRequestException("Unsupported event theme image type.");
    }
    res.setHeader("Content-Type", stored.mimeType || fallbackMime);
    res.setHeader("Content-Length", String(stored.size));
    res.setHeader("Cache-Control", "public, max-age=86400, stale-while-revalidate=3600");
    res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Content-Disposition", "inline");
    return res.end(stored.buffer);
  }

  @Post(":id/theme-assets")
  @RequirePermission("events.manage")
  @ApiConsumes("multipart/form-data")
  @UseInterceptors(FileInterceptor("file", { limits: { fileSize: 10 * 1024 * 1024, files: 1 } }))
  @ApiOperation({ summary: "Upload an image for an event-specific theme" })
  async uploadEventThemeAsset(@Param("id") eventId: string, @UploadedFile() file: Express.Multer.File) {
    if (!file?.buffer?.length) throw new BadRequestException("Choose an image file to upload.");
    if (!this.storage) throw new ServiceUnavailableException("Event theme image storage is unavailable.");
    await this.eventsService.getEventById(eventId);

    const mime = String(file.mimetype || "").toLowerCase();
    const bytes = file.buffer;
    const isPng = bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 && bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a;
    const isJpeg = bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
    const isWebp = bytes.length >= 12 && bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP";
    const valid = (mime === "image/png" && isPng) || ((mime === "image/jpeg" || mime === "image/jpg") && isJpeg) || (mime === "image/webp" && isWebp);
    if (!valid) throw new BadRequestException("Only valid PNG, JPEG, or WebP image files are supported.");

    const extension = isPng ? ".png" : isWebp ? ".webp" : ".jpg";
    const normalizedMime = isPng ? "image/png" : isWebp ? "image/webp" : "image/jpeg";
    const stored = await this.storage.uploadBuffer({
      buffer: bytes,
      originalName: `event-theme${extension}`,
      mimeType: normalizedMime,
      category: "event-theme-assets",
    });
    const token = this.storage.toPublicToken(stored.storageKey, `event-theme${extension}`);
    return {
      data: {
        url: `/api/v1/events/theme-assets/${token}`,
        mimeType: normalizedMime,
        size: stored.size,
      },
      message: "Event theme image uploaded. Save the theme to apply it to the event.",
    };
  }

  @Post(":id/theme-assets/import-drive")
  @RequirePermission("events.manage")
  @ApiOperation({ summary: "Import a public image from Google Drive for an event theme" })
  async importGoogleDriveThemeAsset(
    @Param("id") eventId: string,
    @Body() dto: ImportDriveAssetDto,
  ) {
    await this.eventsService.getEventById(eventId);
    const data = await this.googleDriveImages.importAndStore(eventId, dto.url);
    return {
      data,
      message: "Google Drive image imported successfully. Save the theme to apply it to the event.",
    };
  }

  @Public()
  @Get("public")
  @ApiOperation({ summary: "List published events for the public ICE website" })
  async getPublicEvents(
    @Query("search") search?: string,
    @Query("page") page?: number,
    @Query("limit") limit?: number,
  ) {
    return this.eventsService.getPublicEvents({ search, page, limit });
  }

  @Public()
  @Get("public/:id/overview")
  @ApiOperation({ summary: "Get safe public overview for a published event" })
  async getPublicEventOverview(@Param("id") id: string) {
    return { data: await this.eventsService.getPublicEventOverview(id) };
  }

  @Public()
  @Get("public/:id")
  @ApiOperation({ summary: "Get public event registration form and details" })
  async getPublicEvent(@Param("id") id: string) {
    const form = await this.eventsService.getEventForm(id, true);
    return { data: form };
  }

  @Public()
  @Post("public/:id/submit")
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: "Submit public registration form for an event" })
  async submitPublicEvent(
    @Param("id") id: string,
    @Body() dto: SubmitEventFormDto,
    @CurrentUser() user: any,
  ) {
    const result = await this.eventsService.submitEventForm(id, dto, user?.id);
    return { data: result };
  }

  @Public()
  @Post("upload-id-card")
  @UseInterceptors(FileInterceptor("file", { limits: { fileSize: 5 * 1024 * 1024, files: 1 } }))
  @ApiOperation({ summary: "Securely upload an external attendee identity card image" })
  async uploadIdCard(@UploadedFile() file: Express.Multer.File) {
    if (!file) throw new BadRequestException("Identity card image file is required.");
    const saved = await this.identityDocs.saveIdCardFile(file);
    return { data: saved };
  }

  @Get("submissions/:submissionId/id-card")
  @RequirePermission("events.identity.review")
  @ApiOperation({ summary: "Securely stream attendee identity card image for authorized staff" })
  async getIdCardFile(
    @Param("submissionId") submissionId: string,
    @CurrentUser() user: any,
    @Res() res: Response,
  ) {
    const fileInfo = await this.identityDocs.getIdCardFileForSubmission(submissionId, {
      id: user.id,
      name: user.name || user.email,
    });
    res.setHeader("Content-Type", fileInfo.mimeType);
    res.setHeader("Content-Disposition", `inline; filename="${String(fileInfo.originalFilename).replace(/[\"\r\n]/g, "")}"`);
    res.setHeader("Content-Length", String(fileInfo.buffer.length));
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    return res.end(fileInfo.buffer);
  }

  @Get("my-tickets")
  @ApiOperation({ summary: "List the current attendee's active event tickets and seat maps" })
  async getMyTickets(@CurrentUser() user: any) {
    const data = await this.eventsService.getMyTickets(user?.id);
    return { data };
  }

  @Get(":id/seating-map")
  @RequireAnyPermission("events.seating.manage", "events.manage", "events.venues.view")
  @ApiOperation({ summary: "Get seating map and live reservations for an event" })
  async getSeatingMap(@Param("id") id: string) {
    const data = await this.eventsService.getEventSeatingMap(id);
    return { data };
  }

  // ==========================================
  // ADMIN EVENT CRUD & LIFECYCLE
  // ==========================================

  @Get()
  @RequireAnyPermission(
    "events.view",
    "events.manage",
    "events.checkin",
    "events.submissions.review",
    "events.invitations.manage",
    "events.invitations.send",
    "events.reports.view",
    "events.forms.manage",
    "events.emails.manage",
    "events.seating.manage",
    "events.identity.review",
  )
  @ApiOperation({ summary: "List events with operational summary metrics" })
  async getEvents(
    @Query("search") search?: string,
    @Query("status") status?: EventStatus,
    @Query("page") page?: number,
    @Query("limit") limit?: number,
  ) {
    return this.eventsService.getEvents({ search, status, page, limit });
  }

  @Get("export")
  @RequirePermission("events.view", "data.export")
  @ApiOperation({ summary: "Export events summary to Excel" })
  async exportEvents(
    @Res() res: Response,
    @Query("search") search?: string,
    @Query("status") status?: EventStatus,
    @Query("columns") columns?: string,
  ) {
    const buffer = await this.eventsService.exportEventsToExcel({ search, status, columns });
    const filename = `events_export_${new Date().toISOString().slice(0, 10)}.xlsx`;
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
    return res.end(buffer);
  }

  @Post()
  @RequirePermission("events.manage")
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: "Create a new event" })
  async createEvent(@Body() dto: CreateEventDto, @CurrentUser() user: any) {
    const event = await this.eventsService.createEvent(dto, user.id);
    return { data: event, message: "Event created successfully." };
  }

  @Get(":id")
  @RequireAnyPermission(
    "events.view",
    "events.manage",
    "events.checkin",
    "events.submissions.review",
    "events.invitations.manage",
    "events.invitations.send",
    "events.reports.view",
    "events.forms.manage",
    "events.emails.manage",
    "events.seating.manage",
    "events.identity.review",
    "events.end",
  )
  @ApiOperation({ summary: "Get event details and summary stats" })
  async getEventById(@Param("id") id: string) {
    const data = await this.eventsService.getEventById(id);
    return { data };
  }

  @Patch(":id")
  @RequirePermission("events.manage")
  @ApiOperation({ summary: "Update event details" })
  async updateEvent(
    @Param("id") id: string,
    @Body() dto: UpdateEventDto,
    @CurrentUser() user: any,
  ) {
    const data = await this.eventsService.updateEvent(id, dto, user.id);
    return { data, message: "Event updated successfully." };
  }

  @Delete(":id")
  @RequirePermission("events.manage")
  @ApiOperation({ summary: "Delete an event if it has no submissions or tickets" })
  async deleteEvent(@Param("id") id: string, @CurrentUser() user: any) {
    const data = await this.eventsService.deleteEvent(id, user?.id, user?.name);
    return { data, message: data.message };
  }

  @Post(":id/publish")
  @RequirePermission("events.manage")
  @ApiOperation({ summary: "Publish an event" })
  async publishEvent(@Param("id") id: string, @CurrentUser() user: any) {
    const data = await this.eventsService.publishEvent(id, user.id);
    return { data, message: "Event published successfully." };
  }

  @Post(":id/end")
  @RequirePermission("events.end")
  @ApiOperation({ summary: "Explicitly end an event and finalize check-ins" })
  async endEvent(@Param("id") id: string, @CurrentUser() user: any) {
    const data = await this.eventsService.endEvent(id, user.id);
    return { data, message: "Event has been ended. Check-ins are now closed." };
  }

  @Post(":id/cancel")
  @RequirePermission("events.manage")
  @ApiOperation({ summary: "Cancel an event and revoke active tickets" })
  async cancelEvent(@Param("id") id: string, @CurrentUser() user: any) {
    const data = await this.eventsService.cancelEvent(id, user.id);
    return { data, message: "Event has been cancelled." };
  }

  // ==========================================
  // FORM BUILDER
  // ==========================================

  @Get(":id/form")
  @RequirePermission("events.forms.manage")
  @ApiOperation({ summary: "Get event form definition and questions" })
  async getEventForm(@Param("id") id: string) {
    const data = await this.eventsService.getEventForm(id, false);
    return { data };
  }

  @Put(":id/form")
  @RequirePermission("events.forms.manage")
  @ApiOperation({ summary: "Update event form definition and questions" })
  async updateEventForm(
    @Param("id") id: string,
    @Body() dto: UpdateEventFormDto,
    @CurrentUser() user: any,
  ) {
    const data = await this.eventsService.updateEventForm(id, dto, user.id);
    return { data, message: "Event form saved successfully." };
  }

  // ==========================================
  // SUBMISSIONS REVIEW
  // ==========================================

  @Get(":id/submissions")
  @RequirePermission("events.submissions.review")
  @ApiOperation({ summary: "List event form submissions" })
  async getEventSubmissions(
    @Param("id") id: string,
    @Query("status") status?: EventSubmissionStatus,
    @Query("search") search?: string,
    @Query("page") page?: number,
    @Query("limit") limit?: number,
    @CurrentUser() user?: any,
  ) {
    const hasIdentityReview = Boolean(
      user &&
        (user.role === "Super Admin" ||
          user.permissions?.includes("events.identity.review")),
    );
    return this.eventsService.getEventSubmissions(
      id,
      { status, search, page, limit },
      hasIdentityReview,
    );
  }

  @Get(":id/submissions/export")
  @RequirePermission("events.submissions.review", "data.export")
  @ApiOperation({ summary: "Export event submissions to Excel" })
  async exportSubmissions(
    @Param("id") id: string,
    @Res() res: Response,
    @Query("status") status?: EventSubmissionStatus,
    @Query("search") search?: string,
    @Query("columns") columns?: string,
  ) {
    const buffer = await this.eventsService.exportSubmissionsToExcel(id, { status, search, columns });
    const filename = `event_${id}_submissions_${new Date().toISOString().slice(0, 10)}.xlsx`;
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
    return res.end(buffer);
  }

  @Patch(":id/submissions/:submissionId")
  @RequirePermission("events.submissions.review")
  @ApiOperation({ summary: "Review (Accept or Reject) an event submission" })
  async reviewSubmission(
    @Param("id") id: string,
    @Param("submissionId") submissionId: string,
    @Body() dto: ReviewSubmissionDto,
    @CurrentUser() user: any,
  ) {
    const data = await this.eventsService.reviewSubmission(id, submissionId, dto, user.id);
    return { data, message: `Submission ${dto.status.toLowerCase()} successfully.` };
  }

  @Post(":id/submissions/:submissionId/retry-email")
  @RequirePermission("events.submissions.review")
  @ApiOperation({ summary: "Retry sending decision email for a specific submission" })
  async retrySubmissionEmail(
    @Param("id") id: string,
    @Param("submissionId") submissionId: string,
    @CurrentUser() user: any,
  ) {
    const data = await this.eventsService.retrySubmissionEmail(id, submissionId, user.id);
    return { data, message: data.message };
  }

  // ==========================================
  // INVITATIONS (CUSTOM & BULK)
  // ==========================================

  @Post(":id/invitations/custom")
  @RequirePermission("events.invitations.manage")
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: "Create an individual custom invitation" })
  async createCustomInvitation(
    @Param("id") id: string,
    @Body() dto: CreateCustomInvitationDto,
    @CurrentUser() user: any,
  ) {
    const data = await this.eventsService.createCustomInvitation(id, dto, user.id);
    return { data, message: "Custom invitation created successfully." };
  }

  @Get(":id/invitation-audience-options")
  @RequireAnyPermission("events.invitations.manage", "events.invitations.send", "events.manage")
  @ApiOperation({ summary: "Get minimal audience options (roles, levels, subgroups) for event invitations" })
  async getInvitationAudienceOptions(@Param("id") id: string) {
    const data = await this.eventsService.getInvitationAudienceOptions(id);
    return { data };
  }

  @Post(":id/invitations/bulk-preview")
  @RequireAnyPermission("events.invitations.manage", "events.invitations.send", "events.manage")
  @ApiOperation({ summary: "Preview resolved recipients for bulk audience selection" })
  async previewBulkAudience(
    @Param("id") id: string,
    @Body() audience: BulkInvitationAudienceDto,
  ) {
    const data = await this.eventsService.resolveBulkAudience(id, audience);
    return { data };
  }

  @Post(":id/invitations/bulk-send")
  @RequirePermission("events.invitations.send")
  @ApiOperation({ summary: "Dispatch bulk invitations to targeted audience" })
  async dispatchBulkInvitations(
    @Param("id") id: string,
    @Body() audience: BulkInvitationAudienceDto,
    @CurrentUser() user: any,
  ) {
    const data = await this.eventsService.dispatchBulkInvitations(id, audience, user.id);
    return { data, message: data.message };
  }

  @Post(":id/tickets/:ticketId/retry-email")
  @RequirePermission("events.invitations.send")
  @ApiOperation({ summary: "Retry sending invitation email for a specific ticket" })
  async retryTicketEmail(
    @Param("id") id: string,
    @Param("ticketId") ticketId: string,
    @CurrentUser() user: any,
  ) {
    const data = await this.eventsService.retryTicketEmail(id, ticketId, user.id);
    return { data, message: data.message };
  }

  // ==========================================
  // NOTIFICATIONS & OUTBOX
  // ==========================================

  @Get(":id/notifications")
  @RequirePermission("events.view")
  @ApiOperation({ summary: "List event notification audit records" })
  async getEventNotifications(
    @Param("id") id: string,
    @Query("status") status?: EventNotificationStatus,
    @Query("type") type?: EventNotificationType,
    @Query("page") page?: number,
    @Query("limit") limit?: number,
  ) {
    return this.eventsService.getEventNotifications(id, { status, type, page, limit });
  }

  @Post(":id/notifications/:notificationId/retry")
  @RequirePermission("events.invitations.send")
  @ApiOperation({ summary: "Retry a specific event notification" })
  async retryNotification(
    @Param("id") id: string,
    @Param("notificationId") notificationId: string,
    @CurrentUser() user: any,
  ) {
    const data = await this.eventsService.retryNotification(id, notificationId, user.id);
    return { data, message: data.message };
  }

  @Post(":id/notifications/:notificationId/resend")
  @RequirePermission("events.invitations.send")
  @ApiOperation({ summary: "Explicitly resend an already-sent or existing event notification" })
  async resendNotification(
    @Param("id") id: string,
    @Param("notificationId") notificationId: string,
    @CurrentUser() user: any,
  ) {
    const data = await this.eventsService.resendNotification(id, notificationId, user.id);
    return { data, message: data.message };
  }

  @Post(":id/notifications/reconcile")
  @RequirePermission("events.invitations.send")
  @ApiOperation({ summary: "Trigger reconciliation of stale pending notifications for an event" })
  async reconcileNotifications(
    @Param("id") id: string,
    @Query("staleAgeMs") staleAgeMs?: number,
  ) {
    const data = await this.eventsService.reconcilePendingNotifications({
      eventId: id,
      staleAgeMs: staleAgeMs ? Number(staleAgeMs) : undefined,
    });
    return { data, message: `Reconciled ${data.recoveredCount} pending notifications.` };
  }

  // ==========================================
  // CHECK-IN
  // ==========================================

  @Get(":id/check-in/stats")
  @RequirePermission("events.checkin")
  @ApiOperation({ summary: "Get live check-in statistics and recent arrivals" })
  async getCheckInStats(@Param("id") id: string) {
    const data = await this.eventsService.getCheckInStats(id);
    return { data };
  }

  @Post(":id/check-in")
  @RequirePermission("events.checkin")
  @ApiOperation({ summary: "Check in attendee using scanned or typed identifier" })
  async checkIn(
    @Param("id") id: string,
    @Body() dto: CheckInDto,
    @CurrentUser() user: any,
  ) {
    const data = await this.eventsService.checkIn(id, dto.identifier, user.id);
    return { data, message: `Check-in successful for ${data.fullName}` };
  }

  // ==========================================
  // ATTENDANCE & REPORTING
  // ==========================================

  @Get(":id/attendance")
  @RequirePermission("events.reports.view")
  @ApiOperation({ summary: "Get detailed event attendance report" })
  async getAttendanceReport(
    @Param("id") id: string,
    @Query("search") search?: string,
    @Query("status") status?: EventTicketStatus,
    @Query("source") source?: EventTicketSource,
    @Query("isCheckedIn") isCheckedIn?: string,
    @Query("page") page?: number,
    @Query("limit") limit?: number,
  ) {
    return this.eventsService.getAttendanceReport(id, {
      search,
      status,
      source,
      isCheckedIn,
      page,
      limit,
    });
  }

  @Get(":id/attendance/export")
  @RequirePermission("events.reports.view", "data.export")
  @ApiOperation({ summary: "Export attendance report as Excel or CSV" })
  async exportAttendance(
    @Param("id") id: string,
    @Res() res: Response,
    @Query("search") search?: string,
    @Query("status") status?: EventTicketStatus,
    @Query("source") source?: EventTicketSource,
    @Query("isCheckedIn") isCheckedIn?: string,
    @Query("format") format?: string,
    @Query("columns") columns?: string,
  ) {
    if (format === "csv") {
      const csv = await this.eventsService.exportAttendanceCsv(id);
      res.setHeader("Content-Type", "text/csv");
      res.setHeader("Content-Disposition", `attachment; filename="event-${id}-attendance.csv"`);
      return res.status(200).send(csv);
    }
    const buffer = await this.eventsService.exportAttendanceToExcel(id, {
      search,
      status,
      source,
      isCheckedIn,
      columns,
    });
    const filename = `event_${id}_attendance_${new Date().toISOString().slice(0, 10)}.xlsx`;
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
    return res.end(buffer);
  }

  async exportAttendanceCsv(id: string, res: Response) {
    return this.exportAttendance(id, res, undefined, undefined, undefined, undefined, "csv");
  }

  @Get(":id/invitations/export")
  @RequirePermission("events.manage", "events.invitations.manage", "data.export")
  @ApiOperation({ summary: "Export event invitations list to Excel" })
  async exportInvitations(
    @Param("id") id: string,
    @Res() res: Response,
    @Query("search") search?: string,
    @Query("status") status?: EventTicketStatus,
    @Query("columns") columns?: string,
  ) {
    const buffer = await this.eventsService.exportInvitationsToExcel(id, { search, status, columns });
    const filename = `event_${id}_invitations_${new Date().toISOString().slice(0, 10)}.xlsx`;
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
    return res.end(buffer);
  }

  @Get(":id/check-in-roster/export")
  @RequirePermission("events.manage", "events.checkin", "data.export")
  @ApiOperation({ summary: "Export event check-in roster to Excel" })
  async exportCheckInRoster(
    @Param("id") id: string,
    @Res() res: Response,
    @Query("search") search?: string,
    @Query("isCheckedIn") isCheckedIn?: string,
    @Query("columns") columns?: string,
  ) {
    const buffer = await this.eventsService.exportCheckInRosterToExcel(id, { search, isCheckedIn, columns });
    const filename = `event_${id}_check_in_roster_${new Date().toISOString().slice(0, 10)}.xlsx`;
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
    return res.end(buffer);
  }

  @Get(":id/seating/export")
  @RequirePermission("events.manage", "events.seating.manage", "data.export")
  @ApiOperation({ summary: "Export event seating assignments to Excel" })
  async exportSeating(
    @Param("id") id: string,
    @Res() res: Response,
    @Query("columns") columns?: string,
  ) {
    const buffer = await this.eventsService.exportSeatingToExcel(id, columns);
    const filename = `event_${id}_seating_${new Date().toISOString().slice(0, 10)}.xlsx`;
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
    return res.end(buffer);
  }

  // ==========================================
  // EMAIL SETTINGS & DESIGNER
  // ==========================================

  @Get(":id/email-settings")
  @RequirePermission("events.emails.manage")
  @ApiOperation({ summary: "Get event email notification settings" })
  async getEmailSettings(@Param("id") id: string) {
    const data = await this.eventsService.getEmailSettings(id);
    return { data };
  }

  @Put(":id/email-settings")
  @RequirePermission("events.emails.manage")
  @ApiOperation({ summary: "Update event email notification settings and templates" })
  async updateEmailSettings(
    @Param("id") id: string,
    @Body() dto: UpdateEventEmailSettingsDto,
    @CurrentUser() user: any,
  ) {
    const data = await this.eventsService.updateEmailSettings(id, dto, user.id);
    return { data, message: "Email settings saved successfully." };
  }

  @Post(":id/email-settings/preview")
  @RequirePermission("events.emails.manage")
  @ApiOperation({ summary: "Preview customized email template with event context" })
  async previewEmail(
    @Param("id") id: string,
    @Body() dto: PreviewEventEmailDto,
  ) {
    const data = await this.eventsService.previewEmail(id, dto);
    return { data };
  }
}
