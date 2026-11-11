import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Logger,
  OnModuleInit,
  Optional,
} from "@nestjs/common";
import { PrismaService } from "../database/prisma.service";
import { AuditService } from "../audit/audit.service";
import { QrService } from "./qr.service";
import { ExcelExportService, filterAndValidateColumns } from "../common/excel/excel-export.service";
import { InjectQueue } from "@nestjs/bullmq";
import { Queue } from "bullmq";
import { randomBytes, randomUUID } from "crypto";
import {
  EventStatus,
  EventFormQuestionType,
  EventSubmissionStatus,
  EventTicketSource,
  EventAttendeeType,
  EventTicketStatus,
  EventNotificationType,
  EventNotificationStatus,
  EventAudienceMode,
  EventSeatingMode,
  EventSeatOrderingMode,
  EventSeatAssignmentTiming,
  Prisma,
} from "@prisma/client";
import { isStudentUser, isStudentAccount } from "../common/domain/student-classification";
import { SettingsService } from "../settings/settings.service";
import { SeatAllocationService } from "./venues/seat-allocation.service";
import { validateStudentIdFormat, resolveStudentIdPrefix } from "../auth/registration.constants";
import {
  validateGenderSeatingConfig,
  generateVenueSeats,
  isSeatPermittedForGender,
  GenderSeatingConfig,
  VenueLayoutData,
  VenuePhysicalSeat,
} from "./venues/venue-seating.helper";
import { buildSeatMapData, getLayoutFromSnapshot, renderSeatMapHtml } from "./venues/seat-map-renderer";
import { CreateEventDto } from "./dto/create-event.dto";
import { UpdateEventDto } from "./dto/update-event.dto";
import { UpdateEventFormDto } from "./dto/event-form.dto";
import { SubmitEventFormDto } from "./dto/submit-event-form.dto";
import { ReviewSubmissionDto } from "./dto/review-submission.dto";
import { CreateCustomInvitationDto } from "./dto/custom-invitation.dto";
import { BulkInvitationAudienceDto } from "./dto/bulk-invitation.dto";
import { UpdateEventEmailSettingsDto, PreviewEventEmailDto } from "./dto/event-email-settings.dto";
import { normalizeEventThemeConfig, readEventThemeConfig } from "./event-theme";
import { wrapEventEmailHtml } from "./event-theme";
import { sanitizeHtml } from "../emails/email.renderer";

export const EVENT_EMAILS_QUEUE = "event-emails";

function parseJsonField(val: any) {
  if (!val) return null;
  if (typeof val === "string") {
    try {
      return JSON.parse(val);
    } catch {
      return null;
    }
  }
  return val;
}

function assertGenderSeatingConfiguration(snapshot: any, rawConfig: any) {
  const layout = getLayoutFromSnapshot(snapshot);
  if (!layout) {
    throw new BadRequestException("Choose a valid venue template before enabling gender-separated seating.");
  }
  const config = (typeof rawConfig === "string" ? parseJsonField(rawConfig) : rawConfig) as GenderSeatingConfig;
  if (!config || typeof config !== "object") {
    throw new BadRequestException("Configure male and female seat areas in the visual seating selector.");
  }
  const validation = validateGenderSeatingConfig(layout, config);
  if (!validation.valid) throw new BadRequestException(validation.error);
  const seats = generateVenueSeats(layout);
  const maleCount = seats.filter((seat) => isSeatPermittedForGender(seat, "Male", config)).length;
  const femaleCount = seats.filter((seat) => isSeatPermittedForGender(seat, "Female", config)).length;
  if (!maleCount || !femaleCount) {
    throw new BadRequestException("Assign at least one available seat to both Male and Female participants.");
  }
  return { totalSeats: seats.length, maleSeats: maleCount, femaleSeats: femaleCount };
}

export type EventAffiliationType = "INTERNAL" | "EXTERNAL" | "CUSTOM_ACADEMIC";

export interface EventAffiliationOption {
  id: string;
  label: string;
  type: EventAffiliationType;
  order: number;
  enabled?: boolean;
  codeLabel?: string;
  codePlaceholder?: string;
  codeHelpText?: string;
  faculties?: string[];
  academicYears?: string[];
}

export function parseAffiliationOptions(
  raw: any,
  universityName: string,
  audienceMode: EventAudienceMode = EventAudienceMode.UNIVERSITY_AND_EXTERNAL,
  isPublic = false,
): EventAffiliationOption[] {
  const fallbackUniv = universityName || "Obour University for Science and Technology";
  const defaultInternal: EventAffiliationOption = {
    id: "internal",
    label: fallbackUniv,
    type: "INTERNAL",
    order: 0,
    enabled: true,
  };
  const defaultOther: EventAffiliationOption = {
    id: "other",
    label: "Other (External Guest / Other University)",
    type: "EXTERNAL",
    order: 1,
    enabled: true,
  };

  let parsed: any = raw;
  if (typeof raw === "string") {
    try {
      parsed = JSON.parse(raw);
    } catch {
      parsed = null;
    }
  }

  let options: EventAffiliationOption[] = [];

  if (Array.isArray(parsed) && parsed.length > 0) {
    if (typeof parsed[0] === "string") {
      // Legacy array of strings format
      options = parsed.map((str: string, idx: number) => {
        const isInternal = idx === 0 || (fallbackUniv && str.toLowerCase() === fallbackUniv.toLowerCase());
        return {
          id: isInternal ? "internal" : (str.toUpperCase() === "OTHER" ? "other" : `aff_${idx}`),
          label: str,
          type: isInternal ? "INTERNAL" : "EXTERNAL",
          order: idx,
          enabled: true,
        };
      });
    } else if (typeof parsed[0] === "object" && parsed[0] !== null) {
      // Structured options format
      options = parsed.map((item: any, idx: number) => {
        const rawType = item.type;
        const type: EventAffiliationType =
          rawType === "INTERNAL"
            ? "INTERNAL"
            : rawType === "CUSTOM_ACADEMIC"
            ? "CUSTOM_ACADEMIC"
            : "EXTERNAL";
        const id = String(item.id || (type === "INTERNAL" ? "internal" : `aff_${idx}`)).trim();
        const label = String(
          item.label ||
            item.name ||
            (type === "INTERNAL"
              ? fallbackUniv
              : type === "CUSTOM_ACADEMIC"
              ? "Partner University"
              : "Other"),
        ).trim();
        const order = typeof item.order === "number" ? item.order : idx;
        const enabled = item.enabled !== false;
        const codeLabel = item.codeLabel ? String(item.codeLabel).trim() : (type === "CUSTOM_ACADEMIC" ? "Student / Member Code" : undefined);
        const codePlaceholder = item.codePlaceholder ? String(item.codePlaceholder).trim() : undefined;
        const codeHelpText = item.codeHelpText ? String(item.codeHelpText).trim() : undefined;
        const faculties = Array.isArray(item.faculties)
          ? item.faculties.map((f: any) => String(f).trim()).filter(Boolean)
          : [];
        const academicYears = Array.isArray(item.academicYears)
          ? item.academicYears.map((y: any) => String(y).trim()).filter(Boolean)
          : [];

        return {
          id,
          label,
          type,
          order,
          enabled,
          ...(codeLabel ? { codeLabel } : {}),
          ...(codePlaceholder ? { codePlaceholder } : {}),
          ...(codeHelpText ? { codeHelpText } : {}),
          ...(type === "CUSTOM_ACADEMIC" ? { faculties, academicYears } : {}),
        };
      });
    }
  }

  // Ensure exactly one internal option exists
  const internalCount = options.filter((o) => o.type === "INTERNAL").length;
  if (internalCount === 0) {
    options.unshift(defaultInternal);
  } else if (internalCount > 1) {
    let keptInternal = false;
    options = options.map((o) => {
      if (o.type === "INTERNAL") {
        if (!keptInternal) {
          keptInternal = true;
          return o;
        }
        return { ...o, type: "EXTERNAL" as const };
      }
      return o;
    });
  }

  // If no external option exists and audience is not UNIVERSITY_ONLY, add default other
  if (audienceMode !== EventAudienceMode.UNIVERSITY_ONLY && !options.some((o) => o.type === "EXTERNAL")) {
    options.push(defaultOther);
  }

  // Re-index orders
  options.sort((a, b) => a.order - b.order);
  options = options.map((opt, idx) => ({ ...opt, order: idx }));

  // For public form when event is UNIVERSITY_ONLY, only serve the internal option
  if (isPublic && audienceMode === EventAudienceMode.UNIVERSITY_ONLY) {
    options = options.filter((o) => o.type === "INTERNAL");
  }

  return options;
}

export function validateAffiliationOptions(
  rawOptions: any[],
  universityName: string,
): EventAffiliationOption[] {
  if (!Array.isArray(rawOptions) || rawOptions.length === 0) {
    throw new BadRequestException("Affiliation options must be a non-empty list.");
  }

  const fallbackUniv = universityName || "Obour University for Science and Technology";
  const internalOptions = rawOptions.filter((o) => o.type === "INTERNAL");
  if (internalOptions.length === 0) {
    throw new BadRequestException("Form must contain an internal university student affiliation option.");
  }
  if (internalOptions.length > 1) {
    throw new BadRequestException(
      "Custom affiliation options cannot impersonate the internal university student type. Only one internal affiliation is permitted.",
    );
  }

  const seenIds = new Set<string>();
  const cleaned: EventAffiliationOption[] = [];

  for (let idx = 0; idx < rawOptions.length; idx++) {
    const item = rawOptions[idx];
    const rawType = item.type;
    const type: EventAffiliationType =
      rawType === "INTERNAL"
        ? "INTERNAL"
        : rawType === "CUSTOM_ACADEMIC"
        ? "CUSTOM_ACADEMIC"
        : "EXTERNAL";
    const label = String(item.label || item.name || (type === "INTERNAL" ? fallbackUniv : "")).trim();
    if (!label) {
      throw new BadRequestException(`Affiliation choice #${idx + 1} must have a display label.`);
    }
    if (label.length > 150) {
      throw new BadRequestException(`Affiliation choice label "${label.slice(0, 30)}..." cannot exceed 150 characters.`);
    }

    let id = String(item.id || "").trim();
    if (type === "INTERNAL") {
      id = "internal";
    } else if (!id || id === "internal" || seenIds.has(id)) {
      id = `aff_${Date.now()}_${idx}`;
    }

    if (seenIds.has(id)) {
      id = `aff_${Date.now()}_${idx}_${Math.floor(Math.random() * 1000)}`;
    }
    seenIds.add(id);

    const codeLabel = item.codeLabel ? String(item.codeLabel).trim().slice(0, 100) : (type === "CUSTOM_ACADEMIC" ? "Student / Member Code" : undefined);
    const codePlaceholder = item.codePlaceholder ? String(item.codePlaceholder).trim().slice(0, 150) : undefined;
    const codeHelpText = item.codeHelpText ? String(item.codeHelpText).trim().slice(0, 255) : undefined;
    const faculties = Array.isArray(item.faculties)
      ? item.faculties.map((f: any) => String(f).trim().slice(0, 100)).filter(Boolean)
      : [];
    const academicYears = Array.isArray(item.academicYears)
      ? item.academicYears.map((y: any) => String(y).trim().slice(0, 50)).filter(Boolean)
      : [];

    cleaned.push({
      id,
      label,
      type,
      order: typeof item.order === "number" ? item.order : idx,
      enabled: item.enabled !== false,
      ...(codeLabel ? { codeLabel } : {}),
      ...(codePlaceholder ? { codePlaceholder } : {}),
      ...(codeHelpText ? { codeHelpText } : {}),
      ...(type === "CUSTOM_ACADEMIC" ? { faculties, academicYears } : {}),
    });
  }

  cleaned.sort((a, b) => a.order - b.order);
  return cleaned.map((opt, idx) => ({ ...opt, order: idx }));
}

export function getAffiliationDisplayLabel(
  affiliationKey: string | null | undefined,
  configuredOptions: EventAffiliationOption[],
  fallbackUniversityName: string,
): string {
  if (!affiliationKey) return fallbackUniversityName;
  const upper = affiliationKey.toUpperCase();
  if (upper === "INTERNAL" || affiliationKey === "internal") {
    return configuredOptions.find((o) => o.type === "INTERNAL")?.label || fallbackUniversityName;
  }
  if (upper === "OTHER" || affiliationKey === "other") {
    return (
      configuredOptions.find((o) => o.id === "other" || o.id === "OTHER")?.label ||
      "Other (External Guest / Other University)"
    );
  }
  const match = configuredOptions.find(
    (o) => o.id === affiliationKey || o.label.toLowerCase() === affiliationKey.toLowerCase(),
  );
  if (match) return match.label;
  return affiliationKey;
}

@Injectable()
export class EventsService implements OnModuleInit {
  private readonly logger = new Logger(EventsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly qr: QrService,
    @InjectQueue(EVENT_EMAILS_QUEUE) private readonly emailQueue: Queue,
    private readonly settings: SettingsService,
    private readonly seatAllocation: SeatAllocationService,
    @Optional() private readonly excelExportService?: ExcelExportService,
  ) {}

  async onModuleInit() {
    try {
      if (this.emailQueue?.add) {
        await this.emailQueue.add(
          "reconcile-pending-notifications",
          {},
          {
            jobId: "reconcile-pending-notifications",
            repeat: { every: 60000 },
            removeOnComplete: true,
          },
        );
      }
    } catch (err: any) {
      this.logger.warn(`Could not register repeatable reconciliation job: ${err.message}`);
    }
  }

  private async getRegistrationConfig(): Promise<any> {
    if (typeof (this.settings as any)?.getRegistrationConfig === "function") {
      return (this.settings as any).getRegistrationConfig();
    }
    if (typeof (this.settings as any)?.getSettings === "function") {
      return (this.settings as any).getSettings();
    }
    return {};
  }

  // ==========================================
  // 1. EVENT CREATION AND MANAGEMENT
  // ==========================================

  async createEvent(dto: CreateEventDto, userId: string) {
    const startDate = new Date(dto.startDate);
    const endDate = dto.endDate ? new Date(dto.endDate) : null;
    if (endDate && endDate < startDate) {
      throw new BadRequestException("Event end date must be after start date.");
    }

    const regOpen = dto.registrationOpenAt ? new Date(dto.registrationOpenAt) : null;
    const regClose = dto.registrationCloseAt ? new Date(dto.registrationCloseAt) : null;
    if (regOpen && regClose && regClose < regOpen) {
      throw new BadRequestException("Registration close date must be after open date.");
    }

    if ((dto as any).status && (dto as any).status !== EventStatus.Draft) {
      throw new BadRequestException("New events must start in Draft status.");
    }

    const audienceMode = dto.audienceMode || EventAudienceMode.UNIVERSITY_AND_EXTERNAL;
    let seatingMode = dto.seatingMode || EventSeatingMode.NONE;
    const seatOrderingMode = dto.seatOrderingMode || EventSeatOrderingMode.LEFT_TO_RIGHT;
    const seatAssignmentTiming = dto.seatAssignmentTiming || EventSeatAssignmentTiming.ON_INVITATION;

    let selectedVenue: any = null;
    let venueSnapshot: any = null;
    if (dto.venueTemplateId) {
      selectedVenue = await this.prisma.venueTemplate.findUnique({
        where: { id: dto.venueTemplateId },
      });
      if (!selectedVenue) {
        throw new NotFoundException(`Venue template not found: ${dto.venueTemplateId}`);
      }
      if (!selectedVenue.hasSeatLayout || !selectedVenue.layoutData) {
        if (dto.seatingMode && dto.seatingMode !== EventSeatingMode.NONE) {
          throw new BadRequestException("The selected venue does not have a seat layout. Seating mode must be NONE.");
        }
        seatingMode = EventSeatingMode.NONE;
        venueSnapshot = {
          templateId: selectedVenue.id,
          name: selectedVenue.name,
          description: selectedVenue.description,
          notes: selectedVenue.notes,
          partitionCount: selectedVenue.partitionCount,
          hasSeatLayout: false,
          totalCapacity: 0,
          layoutData: null,
        };
      } else {
        const venueLayout = selectedVenue.layoutData as VenueLayoutData;
        const totalSeats = generateVenueSeats(venueLayout).length;
        venueSnapshot = {
          templateId: selectedVenue.id,
          name: selectedVenue.name,
          description: selectedVenue.description,
          notes: selectedVenue.notes,
          partitionCount: selectedVenue.partitionCount,
          hasSeatLayout: true,
          totalCapacity: totalSeats,
          layoutData: venueLayout,
        };
      }
    }

    if (seatingMode !== EventSeatingMode.NONE && (!selectedVenue || !selectedVenue.hasSeatLayout)) {
      throw new BadRequestException("Select a venue template with a seat layout for events that assign seats.");
    }
    if (seatingMode === EventSeatingMode.GENDER_SEPARATED) {
      const seatCapacity = assertGenderSeatingConfiguration(venueSnapshot, dto.genderSeatingConfig).totalSeats;
      if (dto.capacity && dto.capacity > seatCapacity) {
        throw new BadRequestException(`Total event capacity cannot exceed the venue's ${seatCapacity} physical seats.`);
      }
    } else if (seatingMode !== EventSeatingMode.NONE && venueSnapshot && dto.capacity && dto.capacity > venueSnapshot.totalCapacity) {
      throw new BadRequestException(`Total event capacity cannot exceed the venue's ${venueSnapshot.totalCapacity} physical seats.`);
    }

    const event = await this.prisma.$transaction(async (tx) => {
      if (dto.showCountdownOnWebsite) {
        await tx.event.updateMany({
          where: { showCountdownOnWebsite: true },
          data: { showCountdownOnWebsite: false },
        });
      }

      const created = await tx.event.create({
        data: {
          title: dto.title.trim(),
          description: dto.description?.trim() || null,
          location: selectedVenue?.name || dto.location.trim(),
          startDate,
          endDate,
          registrationOpenAt: regOpen,
          registrationCloseAt: regClose,
          capacity: dto.capacity ?? null,
          universityCapacity: dto.universityCapacity ?? null,
          externalCapacity: dto.externalCapacity ?? null,
          audienceMode,
          registrationFormEnabled: dto.registrationFormEnabled !== false,
          autoApproveUniversityStudents: dto.autoApproveUniversityStudents !== false,
          venueTemplateId: dto.venueTemplateId || null,
          venueSnapshot,
          seatingMode,
          seatOrderingMode,
          seatAssignmentTiming,
          genderSeatingConfig: dto.genderSeatingConfig || null,
          status: EventStatus.Draft,
          coverImage: dto.coverImage || null,
          themeConfig: normalizeEventThemeConfig(dto.themeConfig) as unknown as Prisma.InputJsonValue,
          showCountdownOnWebsite: Boolean(dto.showCountdownOnWebsite),
          createdById: userId,
        },
      });

      const registrationConfig = await this.getRegistrationConfig();
      const universityName = registrationConfig.universityName || "University";
      const affiliationOptions = parseAffiliationOptions(null, universityName, audienceMode, false);

      // Invitation-only events intentionally have no public form.
      if (dto.registrationFormEnabled !== false) {
      // Initialize default form with mandatory system questions
      await tx.eventForm.create({
        data: {
          eventId: created.id,
          title: `${created.title} Registration Form`,
          description: "Please fill out the form below to register for this event.",
          isPublished: false,
          questions: {
            create: [
              {
                title: "Student ID",
                description: "Your official academic student code/ID (required for university attendees).",
                type: EventFormQuestionType.ShortText,
                required: true,
                order: 0,
                isSystem: true,
                systemKey: "studentId",
              },
              {
                title: "Full Name",
                description: "Your official full name.",
                type: EventFormQuestionType.ShortText,
                required: true,
                order: 1,
                isSystem: true,
                systemKey: "fullName",
              },
              {
                title: "Contact Email",
                description: "The primary email address where tickets will be delivered.",
                type: EventFormQuestionType.Email,
                required: true,
                order: 2,
                isSystem: true,
                systemKey: "email",
              },
              {
                title: "Phone Number",
                description: "Your contact phone number.",
                type: EventFormQuestionType.Phone,
                required: true,
                order: 3,
                isSystem: true,
                systemKey: "phone",
              },
              {
                title: "University Affiliation",
                description: "Select your university or academic affiliation.",
                type: EventFormQuestionType.SingleChoice,
                options: JSON.stringify(affiliationOptions),
                required: true,
                order: 4,
                isSystem: true,
                systemKey: "affiliation",
              },
              {
                title: "Gender",
                description: "Required for seating arrangement.",
                type: EventFormQuestionType.SingleChoice,
                options: JSON.stringify(["MALE", "FEMALE"]),
                required: true,
                order: 5,
                isSystem: true,
                systemKey: "gender",
              },
            ],
          },
        },
      });

      }

      // Initialize default email settings
      await tx.eventEmailSettings.create({
        data: {
          eventId: created.id,
          sendAcceptanceEmail: true,
          sendRejectionEmail: true,
          includeQrInAcceptanceEmail: true,
          sendInvitationEmail: true,
          acceptanceSubject: "Registration Approved: {{event_title}}",
          acceptanceHtml: `<p>Hello {{recipient_name}},</p><p>We are delighted to confirm your registration for <strong>{{event_title}}</strong>!</p><p><strong>Date:</strong> {{event_date}} at {{event_time}}<br/><strong>Location:</strong> {{event_location}}</p><p>Please present your ticket QR code below upon arrival at the venue:</p><p style="text-align: center;">{{ticket_qr}}</p>{{seat_map}}<p>Ticket Identifier: <strong>{{ticket_code}}</strong></p><p>See you there!</p>`,
          acceptanceText: "Hello {{recipient_name}},\n\nYour registration for {{event_title}} is approved!\nDate: {{event_date}} {{event_time}}\nLocation: {{event_location}}\nTicket Identifier: {{ticket_code}}",
          rejectionSubject: "Registration Status: {{event_title}}",
          rejectionHtml: "<p>Hello {{recipient_name}},</p><p>Thank you for your interest in <strong>{{event_title}}</strong>.</p><p>Unfortunately, we are unable to accept your registration at this time.</p><p>Best regards,<br/>ICPC OUST Community Team</p>",
          rejectionText: "Hello {{recipient_name}},\n\nThank you for your interest in {{event_title}}. Unfortunately, we are unable to accept your registration at this time.",
          invitationSubject: "You're Invited: {{event_title}}",
          invitationHtml: `<p>Hello {{recipient_name}},</p><p>You are officially invited to attend <strong>{{event_title}}</strong>!</p><p><strong>Date:</strong> {{event_date}} at {{event_time}}<br/><strong>Location:</strong> {{event_location}}</p><p>Here is your ticket QR code for entry:</p><p style="text-align: center;">{{ticket_qr}}</p>{{seat_map}}<p>Ticket Identifier: <strong>{{ticket_code}}</strong></p><p>We look forward to seeing you!</p>`,
          invitationText: "Hello {{recipient_name}},\n\nYou are officially invited to attend {{event_title}}!\nDate: {{event_date}} {{event_time}}\nLocation: {{event_location}}\nTicket Identifier: {{ticket_code}}",
        },
      });

      return created;
    });

    await this.audit.logAction({
      actorId: userId,
      actor: "Staff",
      action: "event.create",
      target: `Event:${event.id}`,
      metadata: JSON.stringify({ title: event.title, status: event.status }),
    });

    return this.getEventById(event.id);
  }

  async getPublicEvents(query: { search?: string; page?: number; limit?: number } = {}) {
    const page = Math.max(1, Number(query.page) || 1);
    const limit = Math.min(48, Math.max(1, Number(query.limit) || 24));
    const skip = (page - 1) * limit;
    const where: Prisma.EventWhereInput = { status: EventStatus.Published };

    if (query.search?.trim()) {
      const search = query.search.trim();
      where.OR = [
        { title: { contains: search } },
        { location: { contains: search } },
        { description: { contains: search } },
      ];
    }

    const [total, events] = await Promise.all([
      this.prisma.event.count({ where }),
      this.prisma.event.findMany({
        where,
        skip,
        take: limit,
        orderBy: { startDate: "asc" },
        select: {
          id: true,
          title: true,
          description: true,
          location: true,
          startDate: true,
          endDate: true,
          registrationOpenAt: true,
          registrationCloseAt: true,
          registrationFormEnabled: true,
          capacity: true,
          coverImage: true,
          themeConfig: true,
          createdAt: true,
        },
      }),
    ]);

    return {
      data: events.map((event) => ({
        ...event,
        startDate: event.startDate.toISOString(),
        endDate: event.endDate?.toISOString() || null,
        registrationOpenAt: event.registrationOpenAt?.toISOString() || null,
        registrationCloseAt: event.registrationCloseAt?.toISOString() || null,
        themeConfig: readEventThemeConfig(event.themeConfig),
      })),
      meta: { page, limit, total, totalPages: Math.ceil(total / limit) },
    };
  }

  async getPublicEventOverview(id: string) {
    const event = await this.prisma.event.findFirst({
      where: { id, status: EventStatus.Published },
      select: {
        id: true,
        title: true,
        description: true,
        location: true,
        startDate: true,
        endDate: true,
        registrationOpenAt: true,
        registrationCloseAt: true,
        registrationFormEnabled: true,
        capacity: true,
        coverImage: true,
        themeConfig: true,
      },
    });

    if (!event) throw new NotFoundException("Published event not found.");

    return {
      ...event,
      startDate: event.startDate.toISOString(),
      endDate: event.endDate?.toISOString() || null,
      registrationOpenAt: event.registrationOpenAt?.toISOString() || null,
      registrationCloseAt: event.registrationCloseAt?.toISOString() || null,
      themeConfig: readEventThemeConfig(event.themeConfig),
    };
  }

  async getEvents(query: { search?: string; status?: EventStatus; page?: number; limit?: number }) {
    const page = Math.max(1, Number(query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(query.limit) || 20));
    const skip = (page - 1) * limit;

    const where: Prisma.EventWhereInput = {};
    if (query.status) {
      where.status = query.status;
    }
    if (query.search) {
      const s = query.search.trim();
      where.OR = [
        { title: { contains: s } },
        { location: { contains: s } },
        { description: { contains: s } },
      ];
    }

    const [total, events] = await Promise.all([
      this.prisma.event.count({ where }),
      this.prisma.event.findMany({
        where,
        skip,
        take: limit,
        orderBy: { startDate: "desc" },
        include: {
          _count: {
            select: {
              submissions: true,
              tickets: true,
            },
          },
        },
      }),
    ]);

    // Compute live operational counts for each event
    const eventIds = events.map((e) => e.id);
    const ticketStats = await this.prisma.eventTicket.groupBy({
      by: ["eventId", "isCheckedIn", "status"],
      where: { eventId: { in: eventIds } },
      _count: { _all: true },
    });

    const statsMap: Record<string, { acceptedCount: number; checkedInCount: number }> = {};
    for (const stat of ticketStats) {
      if (!statsMap[stat.eventId]) {
        statsMap[stat.eventId] = { acceptedCount: 0, checkedInCount: 0 };
      }
      if (stat.status === EventTicketStatus.Active) {
        statsMap[stat.eventId].acceptedCount += stat._count._all;
        if (stat.isCheckedIn) {
          statsMap[stat.eventId].checkedInCount += stat._count._all;
        }
      }
    }

    const data = events.map((event) => {
      const stats = statsMap[event.id] || { acceptedCount: 0, checkedInCount: 0 };
      const attendanceRate =
        stats.acceptedCount > 0
          ? Math.round((stats.checkedInCount / stats.acceptedCount) * 1000) / 10
          : 0;

      return {
        id: event.id,
        title: event.title,
        description: event.description,
        location: event.location,
        startDate: event.startDate.toISOString(),
        endDate: event.endDate?.toISOString() || null,
        registrationOpenAt: event.registrationOpenAt?.toISOString() || null,
        registrationCloseAt: event.registrationCloseAt?.toISOString() || null,
        capacity: event.capacity,
        status: event.status,
        coverImage: event.coverImage,
        showCountdownOnWebsite: Boolean(event.showCountdownOnWebsite),
        createdAt: event.createdAt.toISOString(),
        registeredCount: event._count.submissions,
        acceptedCount: stats.acceptedCount,
        checkedInCount: stats.checkedInCount,
        attendanceRate,
      };
    });

    return {
      data,
      meta: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  async getEventById(id: string) {
    const event = await this.prisma.event.findUnique({
      where: { id },
      include: {
        createdBy: { select: { id: true, name: true, email: true } },
        endedBy: { select: { id: true, name: true, email: true } },
        _count: {
          select: {
            submissions: true,
            tickets: true,
          },
        },
      },
    });

    if (!event) {
      throw new NotFoundException(`Event not found: ${id}`);
    }

    const [ticketCounts, submissionCounts] = await Promise.all([
      this.prisma.eventTicket.groupBy({
        by: ["status", "isCheckedIn"],
        where: { eventId: id },
        _count: { _all: true },
      }),
      this.prisma.eventSubmission.groupBy({
        by: ["status"],
        where: { eventId: id },
        _count: { _all: true },
      }),
    ]);

    let activeTickets = 0;
    let checkedInTickets = 0;
    for (const tc of ticketCounts) {
      if (tc.status === EventTicketStatus.Active) {
        activeTickets += tc._count._all;
        if (tc.isCheckedIn) checkedInTickets += tc._count._all;
      }
    }

    let pendingSubmissions = 0;
    let acceptedSubmissions = 0;
    let rejectedSubmissions = 0;
    for (const sc of submissionCounts) {
      if (sc.status === EventSubmissionStatus.Pending) pendingSubmissions += sc._count._all;
      if (sc.status === EventSubmissionStatus.Accepted) acceptedSubmissions += sc._count._all;
      if (sc.status === EventSubmissionStatus.Rejected) rejectedSubmissions += sc._count._all;
    }

    const attendanceRate =
      activeTickets > 0 ? Math.round((checkedInTickets / activeTickets) * 1000) / 10 : 0;

    return {
      ...event,
      startDate: event.startDate ? (event.startDate instanceof Date ? event.startDate.toISOString() : new Date(event.startDate).toISOString()) : new Date().toISOString(),
      endDate: event.endDate ? (event.endDate instanceof Date ? event.endDate.toISOString() : new Date(event.endDate).toISOString()) : null,
      registrationOpenAt: event.registrationOpenAt?.toISOString() || null,
      registrationCloseAt: event.registrationCloseAt?.toISOString() || null,
      createdAt: event.createdAt?.toISOString() || new Date().toISOString(),
      updatedAt: event.updatedAt?.toISOString() || new Date().toISOString(),
      endedAt: event.endedAt?.toISOString() || null,
      stats: {
        totalSubmissions: event._count?.submissions || 0,
        pendingSubmissions,
        acceptedSubmissions,
        rejectedSubmissions,
        eligibleAttendees: activeTickets,
        checkedInAttendees: checkedInTickets,
        absentAttendees: Math.max(0, activeTickets - checkedInTickets),
        attendanceRate,
      },
    };
  }

  async updateEvent(id: string, dto: UpdateEventDto, userId: string) {
    if ((dto as any).status !== undefined) {
      throw new BadRequestException("Event status cannot be modified via update. Use dedicated lifecycle endpoints.");
    }

    const existing = await this.prisma.event.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException(`Event not found: ${id}`);

    const data: Prisma.EventUpdateInput = {};
    if (dto.title !== undefined) {
      const trimmedTitle = dto.title.trim();
      if (!trimmedTitle) {
        throw new BadRequestException("Event title cannot be empty.");
      }
      data.title = trimmedTitle;
    }
    if (dto.description !== undefined) {
      data.description = dto.description && typeof dto.description === "string" ? dto.description.trim() || null : null;
    }
    if (dto.location !== undefined) {
      data.location = dto.location ? dto.location.trim() : existing.location;
    }
    if (dto.startDate !== undefined) data.startDate = new Date(dto.startDate);
    if (dto.endDate !== undefined) data.endDate = dto.endDate ? new Date(dto.endDate) : null;
    if (dto.registrationOpenAt !== undefined) {
      data.registrationOpenAt = dto.registrationOpenAt ? new Date(dto.registrationOpenAt) : null;
    }
    if (dto.registrationCloseAt !== undefined) {
      data.registrationCloseAt = dto.registrationCloseAt ? new Date(dto.registrationCloseAt) : null;
    }
    if (dto.capacity !== undefined) {
      if (dto.capacity !== null) {
        const activeTicketsCount = await this.prisma.eventTicket.count({
          where: { eventId: id, status: EventTicketStatus.Active },
        });
        if (dto.capacity < activeTicketsCount) {
          throw new BadRequestException(
            `Event capacity cannot be reduced to ${dto.capacity} because there are already ${activeTicketsCount} active registered attendee(s).`,
          );
        }
      }
      data.capacity = dto.capacity;
      if (dto.capacity === null) {
        if (dto.universityCapacity === undefined) data.universityCapacity = null;
        if (dto.externalCapacity === undefined) data.externalCapacity = null;
      }
    }
    if (dto.autoApproveUniversityStudents !== undefined) {
      data.autoApproveUniversityStudents = dto.autoApproveUniversityStudents;
    }
    if (dto.registrationFormEnabled !== undefined) {
      data.registrationFormEnabled = dto.registrationFormEnabled;
    }
    if (dto.seatAssignmentTiming !== undefined) {
      data.seatAssignmentTiming = dto.seatAssignmentTiming;
    }
    if (dto.universityCapacity !== undefined) {
      if (dto.universityCapacity !== null) {
        const activeUnivCount = await this.prisma.eventTicket.count({
          where: { eventId: id, status: EventTicketStatus.Active, affiliation: "INTERNAL" },
        });
        if (dto.universityCapacity < activeUnivCount) {
          throw new BadRequestException(
            `University student capacity cannot be reduced to ${dto.universityCapacity} because there are already ${activeUnivCount} active university attendee(s).`,
          );
        }
      }
      data.universityCapacity = dto.universityCapacity;
    }
    if (dto.externalCapacity !== undefined) {
      if (dto.externalCapacity !== null) {
        const activeExtCount = await this.prisma.eventTicket.count({
          where: { eventId: id, status: EventTicketStatus.Active, affiliation: "OTHER" },
        });
        if (dto.externalCapacity < activeExtCount) {
          throw new BadRequestException(
            `External attendee capacity cannot be reduced to ${dto.externalCapacity} because there are already ${activeExtCount} active external attendee(s).`,
          );
        }
      }
      data.externalCapacity = dto.externalCapacity;
    }
    if (dto.audienceMode !== undefined) data.audienceMode = dto.audienceMode;
    if (dto.seatingMode !== undefined) {
      if (dto.seatingMode === EventSeatingMode.NONE && existing.seatingMode !== EventSeatingMode.NONE) {
        const [assignedSeatsCount, reservationsCount] = await Promise.all([
          this.prisma.eventTicket.count({
            where: { eventId: id, status: EventTicketStatus.Active, seatNumber: { not: null } },
          }),
          this.prisma.eventSeatReservation.count({ where: { eventId: id } }),
        ]);
        if (assignedSeatsCount > 0 || reservationsCount > 0) {
          throw new BadRequestException(
            `Cannot disable assigned seating mode because this event has ${assignedSeatsCount} active ticket(s) with assigned seats and ${reservationsCount} seat reservation(s). Reassign or clear allocated seats before disabling seating.`,
          );
        }
      }
      data.seatingMode = dto.seatingMode;
    }
    if (dto.seatOrderingMode) data.seatOrderingMode = dto.seatOrderingMode;
    if (dto.genderSeatingConfig !== undefined) data.genderSeatingConfig = dto.genderSeatingConfig || null;
    if (dto.coverImage !== undefined) {
      data.coverImage = dto.coverImage && typeof dto.coverImage === "string" ? dto.coverImage.trim() || null : null;
    }
    if (dto.themeConfig !== undefined) {
      data.themeConfig = normalizeEventThemeConfig(dto.themeConfig, existing.themeConfig) as unknown as Prisma.InputJsonValue;
    }
    if (dto.showCountdownOnWebsite !== undefined) {
      if (dto.showCountdownOnWebsite) {
        await this.prisma.event.updateMany({
          where: { id: { not: id }, showCountdownOnWebsite: true },
          data: { showCountdownOnWebsite: false },
        });
        data.showCountdownOnWebsite = true;
      } else {
        data.showCountdownOnWebsite = false;
      }
    }

    if (dto.venueTemplateId !== undefined) {
      if (dto.venueTemplateId) {
        if (existing.venueTemplateId && dto.venueTemplateId !== existing.venueTemplateId) {
          const [assignedSeatsCount, reservationsCount] = await Promise.all([
            this.prisma.eventTicket.count({
              where: { eventId: id, status: EventTicketStatus.Active, seatNumber: { not: null } },
            }),
            this.prisma.eventSeatReservation.count({ where: { eventId: id } }),
          ]);
          if (assignedSeatsCount > 0 || reservationsCount > 0) {
            throw new BadRequestException(
              `Cannot change venue template because this event has ${assignedSeatsCount} active ticket(s) with assigned seats and ${reservationsCount} seat reservation(s). Reassign or clear allocated seats before switching venue templates.`,
            );
          }
        }
        const venue = await this.prisma.venueTemplate.findUnique({
          where: { id: dto.venueTemplateId },
        });
        if (!venue) throw new NotFoundException(`Venue template not found: ${dto.venueTemplateId}`);
        if (!venue.hasSeatLayout || !venue.layoutData) {
          if ((dto.seatingMode ?? existing.seatingMode) !== EventSeatingMode.NONE) {
            throw new BadRequestException("The selected venue does not have a seat layout. Seating mode must be NONE.");
          }
          data.seatingMode = EventSeatingMode.NONE;
          data.venueSnapshot = {
            templateId: venue.id,
            name: venue.name,
            description: venue.description,
            notes: venue.notes,
            partitionCount: venue.partitionCount,
            hasSeatLayout: false,
            totalCapacity: 0,
            layoutData: null,
          } as any;
        } else {
          const layout = venue.layoutData as unknown as VenueLayoutData;
          data.venueSnapshot = {
            templateId: venue.id,
            name: venue.name,
            description: venue.description,
            notes: venue.notes,
            partitionCount: venue.partitionCount,
            hasSeatLayout: true,
            totalCapacity: generateVenueSeats(layout).length,
            layoutData: layout,
          } as any;
        }
        data.location = venue.name;
        data.venueTemplate = { connect: { id: dto.venueTemplateId } };
      } else {
        if ((dto.seatingMode ?? existing.seatingMode) !== EventSeatingMode.NONE) {
          throw new BadRequestException("A venue template is required while assigned seating is enabled.");
        }
        if (existing.venueTemplateId) {
          const [assignedSeatsCount, reservationsCount] = await Promise.all([
            this.prisma.eventTicket.count({
              where: { eventId: id, status: EventTicketStatus.Active, seatNumber: { not: null } },
            }),
            this.prisma.eventSeatReservation.count({ where: { eventId: id } }),
          ]);
          if (assignedSeatsCount > 0 || reservationsCount > 0) {
            throw new BadRequestException(
              `Cannot remove venue template because this event has ${assignedSeatsCount} active ticket(s) with assigned seats and ${reservationsCount} seat reservation(s).`,
            );
          }
        }
        data.venueSnapshot = null;
        data.venueTemplate = { disconnect: true };
      }
    }

    const effectiveSeatingMode = data.seatingMode ?? dto.seatingMode ?? existing.seatingMode;
    const effectiveSnapshot = data.venueSnapshot !== undefined ? data.venueSnapshot : existing.venueSnapshot;
    const effectiveGenderConfig = dto.genderSeatingConfig !== undefined
      ? dto.genderSeatingConfig
      : existing.genderSeatingConfig;
    if (effectiveSeatingMode !== EventSeatingMode.NONE) {
      if (!effectiveSnapshot) {
        throw new BadRequestException("Select a venue template for events that assign seats.");
      }
      const snapshotObj = parseJsonField(effectiveSnapshot);
      if (snapshotObj?.hasSeatLayout === false) {
        throw new BadRequestException("The selected venue does not have a seat layout. Seating mode must be NONE.");
      }
    }
    if (effectiveSeatingMode === EventSeatingMode.GENDER_SEPARATED) {
      const seatCapacity = assertGenderSeatingConfiguration(effectiveSnapshot, effectiveGenderConfig).totalSeats;
      const proposedCapacity = dto.capacity !== undefined ? dto.capacity : existing.capacity;
      if (proposedCapacity && proposedCapacity > seatCapacity) {
        throw new BadRequestException(`Total event capacity cannot exceed the venue's ${seatCapacity} physical seats.`);
      }

      if (dto.genderSeatingConfig !== undefined || (dto.seatingMode !== undefined && dto.seatingMode !== existing.seatingMode)) {
        const assignedTickets = await this.prisma.eventTicket.findMany({
          where: { eventId: id, status: EventTicketStatus.Active, seatNumber: { not: null } },
          select: { id: true, seatNumber: true, gender: true, user: { select: { gender: true } } },
        });

        if (assignedTickets.length > 0) {
          const layout = getLayoutFromSnapshot(effectiveSnapshot);
          if (layout) {
            const seats = generateVenueSeats(layout);
            const seatMap = new Map<string, VenuePhysicalSeat>(seats.map((s) => [s.seatNumber, s]));
            const parsedConfig = parseJsonField(effectiveGenderConfig) as GenderSeatingConfig;

            for (const ticket of assignedTickets) {
              const seatObj = seatMap.get(ticket.seatNumber!);
              const attendeeGender = (ticket.gender || ticket.user?.gender) as "Male" | "Female" | undefined;
              if (seatObj && attendeeGender && (attendeeGender === "Male" || attendeeGender === "Female")) {
                const permitted = isSeatPermittedForGender(seatObj, attendeeGender, parsedConfig);
                if (!permitted) {
                  throw new BadRequestException(
                    `Cannot update gender seating configuration: seat ${ticket.seatNumber} is already occupied by a ${attendeeGender} attendee and conflicts with the new allocation rules.`,
                  );
                }
              }
            }
          }
        }
      }
    }

    const updated = await this.prisma.event.update({
      where: { id },
      data,
    });

    await this.audit.logAction({
      actorId: userId,
      actor: "Staff",
      action: "event.update",
      target: `Event:${id}`,
      metadata: JSON.stringify(dto),
    });

    return this.getEventById(updated.id);
  }

  async deleteEvent(id: string, userId?: string, userName?: string) {
    return this.prisma.$transaction(async (tx) => {
      // 1. Lock the event row to serialize against concurrent registrations, ticket issuance, or updates
      const lockedEvents = await tx.$queryRaw<
        Array<{ id: string; title: string; status: string; startDate: Date }>
      >`
        SELECT id, title, status, startDate
        FROM \`Event\`
        WHERE id = ${id}
        FOR UPDATE
      `;

      if (!lockedEvents || lockedEvents.length === 0) {
        throw new NotFoundException(`Event not found: ${id}`);
      }

      const event = lockedEvents[0];

      // 2. Inspect all dependent attendee, registration, and dispatch records under transaction lock
      const [submissionsCount, ticketsCount, notificationsCount, reservationsCount] =
        await Promise.all([
          tx.eventSubmission.count({ where: { eventId: id } }),
          tx.eventTicket.count({ where: { eventId: id } }),
          tx.eventNotification.count({ where: { eventId: id } }),
          tx.eventSeatReservation.count({ where: { eventId: id } }),
        ]);

      if (submissionsCount > 0 || ticketsCount > 0 || notificationsCount > 0 || reservationsCount > 0) {
        const details: string[] = [];
        if (submissionsCount > 0) details.push(`${submissionsCount} submission(s)`);
        if (ticketsCount > 0) details.push(`${ticketsCount} issued ticket(s)`);
        if (notificationsCount > 0) details.push(`${notificationsCount} notification record(s)`);
        if (reservationsCount > 0) details.push(`${reservationsCount} seat reservation(s)`);

        throw new BadRequestException(
          `Cannot delete event '${event.title}' because it has historical attendee or dispatch records (${details.join(", ")}). Deletion of events with attendee data or notification logs is prohibited to preserve audit and attendance history.`,
        );
      }

      // 3. Safe configuration cleanup: questions, form, email settings
      const form = await tx.eventForm.findUnique({ where: { eventId: id } });
      if (form) {
        await tx.eventFormQuestion.deleteMany({ where: { formId: form.id } });
        await tx.eventForm.delete({ where: { id: form.id } });
      }
      await tx.eventEmailSettings.deleteMany({ where: { eventId: id } });

      // 4. Physical event deletion
      await tx.event.delete({ where: { id } });

      // 5. Durable audit log
      await tx.auditLog.create({
        data: {
          actorId: userId || null,
          actorNameSnapshot: userName || "Staff",
          actor: userName || "Staff",
          action: "Delete Event",
          target: event.title,
          status: "Success",
          metadata: JSON.stringify({
            eventId: id,
            title: event.title,
            startDate: event.startDate,
            status: event.status,
          }),
        },
      });

      return {
        success: true,
        message: `Event '${event.title}' was deleted successfully.`,
      };
    });
  }

  async publishEvent(id: string, userId: string) {
    await this.prisma.$transaction(async (tx) => {
      const locked = await tx.$queryRawUnsafe<Array<{ id: string; status: string; registrationFormEnabled: boolean }>>(
        "SELECT id, status, registrationFormEnabled FROM `Event` WHERE id = ? FOR UPDATE",
        id,
      );
      const eventRow = locked[0];
      if (!eventRow) throw new NotFoundException(`Event not found: ${id}`);
      if (eventRow.status === EventStatus.Ended || eventRow.status === EventStatus.Cancelled) {
        throw new BadRequestException(`Cannot publish an event with terminal status ${eventRow.status}.`);
      }
      const isFormDisabled =
        eventRow.registrationFormEnabled === false ||
        (eventRow.registrationFormEnabled as any) === 0 ||
        (eventRow.registrationFormEnabled as any) === "false";
      if (!isFormDisabled) {
      // Repair legacy mandatory fields so previously optional Student ID data cannot block publishing.
      const formIdentity = await tx.eventForm.findUnique({ where: { eventId: id }, select: { id: true } });
      if (!formIdentity) throw new NotFoundException(`Registration form is enabled but missing for event: ${id}`);
      const identityFields = [
        { systemKey: "studentId", title: "Student ID", description: "Your official academic student code/ID (required for university attendees).", type: EventFormQuestionType.ShortText, order: 0 },
        { systemKey: "fullName", title: "Full Name", description: "Your official full name.", type: EventFormQuestionType.ShortText, order: 1 },
        { systemKey: "email", title: "Contact Email", description: "The primary email address where tickets will be delivered.", type: EventFormQuestionType.Email, order: 2 },
        { systemKey: "phone", title: "Phone Number", description: "Your contact phone number.", type: EventFormQuestionType.Phone, order: 3 },
      ];
      for (const field of identityFields) {
        await tx.eventFormQuestion.upsert({
          where: { formId_systemKey: { formId: formIdentity.id, systemKey: field.systemKey } },
          update: { title: field.title, description: field.description, type: field.type, required: true, enabled: true, isSystem: true },
          create: { formId: formIdentity.id, ...field, required: true, enabled: true, isSystem: true },
        });
      }
      await tx.eventFormQuestion.updateMany({
        where: { formId: formIdentity.id, systemKey: { in: ["studentId", "fullName", "email", "phone"] } },
        data: { required: true, enabled: true, isSystem: true },
      });
      await tx.eventFormQuestion.upsert({
        where: { formId_systemKey: { formId: formIdentity.id, systemKey: "gender" } },
        update: {
          title: "Gender",
          description: "Required for event registration.",
          type: EventFormQuestionType.SingleChoice,
          options: JSON.stringify(["MALE", "FEMALE"]),
          required: true,
          enabled: true,
          isSystem: true,
        },
        create: {
          formId: formIdentity.id,
          title: "Gender",
          description: "Required for event registration.",
          type: EventFormQuestionType.SingleChoice,
          options: JSON.stringify(["MALE", "FEMALE"]),
          required: true,
          enabled: true,
          order: 4,
          isSystem: true,
          systemKey: "gender",
        },
      });

      // Re-read form and questions within transaction after the mandatory field is ensured.
      const form = await tx.eventForm.findUnique({
        where: { eventId: id },
        include: { questions: true },
      });
      if (!form) {
        throw new NotFoundException(`Event form not found for event: ${id}`);
      }

      const questions = form.questions || [];
      const hasStudentId = questions.some((q) => q.systemKey === "studentId" && q.enabled && q.required);
      const hasFullName = questions.some((q) => q.systemKey === "fullName" && q.enabled && q.required);
      const hasEmail = questions.some((q) => q.systemKey === "email" && q.enabled && q.required);
      const hasPhone = questions.some((q) => q.systemKey === "phone" && q.enabled && q.required);
      const hasGender = questions.some((q) => q.systemKey === "gender" && q.isSystem && q.enabled && q.required);

      if (!hasStudentId || !hasFullName || !hasEmail || !hasPhone) {
        throw new BadRequestException(
          "Event form is missing mandatory identity fields (Student ID, Full Name, Contact Email, Phone Number).",
        );
      }
      if (!hasGender) {
        throw new BadRequestException("Event form is missing its mandatory Gender system question.");
      }

      }

      const eventForPublishing = await tx.event.findUnique({ where: { id } });
      if (!eventForPublishing) throw new NotFoundException(`Event not found: ${id}`);
      if (eventForPublishing.seatingMode && eventForPublishing.seatingMode !== EventSeatingMode.NONE) {
        if (!eventForPublishing.venueSnapshot) {
          throw new BadRequestException("A venue template is required before publishing an event with assigned seating.");
        }
        const snapshotObj = parseJsonField(eventForPublishing.venueSnapshot);
        if (snapshotObj?.hasSeatLayout === false) {
          throw new BadRequestException("Cannot publish an event with assigned seating using a venue without a seat layout.");
        }
      }
      if (eventForPublishing.seatingMode === EventSeatingMode.GENDER_SEPARATED) {
        assertGenderSeatingConfiguration(eventForPublishing.venueSnapshot, eventForPublishing.genderSeatingConfig);
      }

      await tx.event.update({
        where: { id },
        data: { status: EventStatus.Published },
      });
      if (eventRow.registrationFormEnabled) {
        await tx.eventForm.update({
          where: { eventId: id },
          data: { isPublished: true },
        });
      }

      await this.audit.logAction({
        actorId: userId,
        actor: "Staff",
        action: "event.publish",
        target: `Event:${id}`,
      });
    });

    return this.getEventById(id);
  }

  async endEvent(id: string, userId: string) {
    await this.prisma.$transaction(async (tx) => {
      const locked = await tx.$queryRawUnsafe<Array<{ id: string; status: string }>>(
        "SELECT id, status FROM `Event` WHERE id = ? FOR UPDATE",
        id,
      );
      const event = locked[0];
      if (!event) throw new NotFoundException(`Event not found: ${id}`);
      if (event.status === EventStatus.Ended) {
        return;
      }
      if (event.status === EventStatus.Cancelled) {
        throw new BadRequestException("Cannot end a cancelled event.");
      }

      await tx.event.update({
        where: { id },
        data: {
          status: EventStatus.Ended,
          endedAt: new Date(),
          endedById: userId,
          showCountdownOnWebsite: false,
        },
      });

      await this.audit.logAction({
        actorId: userId,
        actor: "Staff",
        action: "event.end",
        target: `Event:${id}`,
      });
    });

    return this.getEventById(id);
  }

  async cancelEvent(id: string, userId: string) {
    await this.prisma.$transaction(async (tx) => {
      const locked = await tx.$queryRawUnsafe<Array<{ id: string; status: string }>>(
        "SELECT id, status FROM `Event` WHERE id = ? FOR UPDATE",
        id,
      );
      const event = locked[0];
      if (!event) throw new NotFoundException(`Event not found: ${id}`);
      if (event.status === EventStatus.Ended) {
        throw new BadRequestException("Cannot cancel an event that has already ended.");
      }
      if (event.status === EventStatus.Cancelled) {
        return;
      }

      await tx.event.update({
        where: { id },
        data: {
          status: EventStatus.Cancelled,
          showCountdownOnWebsite: false,
        },
      });
      await tx.eventTicket.updateMany({
        where: { eventId: id, status: EventTicketStatus.Active },
        data: { status: EventTicketStatus.Cancelled },
      });

      await this.audit.logAction({
        actorId: userId,
        actor: "Staff",
        action: "event.cancel",
        target: `Event:${id}`,
      });
    });

    return this.getEventById(id);
  }

  async getActiveCountdown() {
    const now = new Date();
    const event = await this.prisma.event.findFirst({
      where: {
        showCountdownOnWebsite: true,
        status: EventStatus.Published,
        startDate: { gt: now },
      },
      select: {
        id: true,
        title: true,
        startDate: true,
        endDate: true,
        location: true,
      },
      orderBy: {
        startDate: "asc",
      },
    });

    if (!event) return null;

    return {
      id: event.id,
      title: event.title,
      startDate: event.startDate.toISOString(),
      endDate: event.endDate ? event.endDate.toISOString() : null,
      location: event.location,
    };
  }

  // ==========================================
  // 2. ADVANCED FORM BUILDER & SUBMISSIONS
  // ==========================================

  private async ensureMandatorySystemQuestions(formId: string) {
    const definitions = [
      { systemKey: "studentId", title: "Student ID", description: "Your official academic student code/ID (required for university attendees).", type: EventFormQuestionType.ShortText, order: 0 },
      { systemKey: "fullName", title: "Full Name", description: "Your official full name.", type: EventFormQuestionType.ShortText, order: 1 },
      { systemKey: "email", title: "Contact Email", description: "The email address where event updates and tickets are delivered.", type: EventFormQuestionType.Email, order: 2 },
      { systemKey: "phone", title: "Phone Number", description: "Your contact phone number.", type: EventFormQuestionType.Phone, order: 3 },
      { systemKey: "gender", title: "Gender", description: "Required for event registration.", type: EventFormQuestionType.SingleChoice, order: 4, options: JSON.stringify(["MALE", "FEMALE"]) },
    ] as const;

    for (const field of definitions) {
      await this.prisma.eventFormQuestion.upsert({
        where: { formId_systemKey: { formId, systemKey: field.systemKey } },
        update: {
          title: field.title,
          description: field.description,
          type: field.type,
          required: true,
          enabled: true,
          isSystem: true,
          ...(field.systemKey === "gender" ? { options: JSON.stringify(["MALE", "FEMALE"]) } : {}),
        },
        create: {
          formId,
          title: field.title,
          description: field.description,
          type: field.type,
          required: true,
          enabled: true,
          isSystem: true,
          systemKey: field.systemKey,
          order: field.order,
          ...(field.systemKey === "gender" ? { options: JSON.stringify(["MALE", "FEMALE"]) } : {}),
        },
      });
    }

    const existingAff = await this.prisma.eventFormQuestion.findUnique({
      where: { formId_systemKey: { formId, systemKey: "affiliation" } },
    });
    if (!existingAff) {
      const regConfig = await this.getRegistrationConfig();
      const uName = regConfig?.universityName || "Obour University for Science and Technology";
      const defaultOpts = parseAffiliationOptions(null, uName, EventAudienceMode.UNIVERSITY_AND_EXTERNAL, false);
      await this.prisma.eventFormQuestion.create({
        data: {
          formId,
          title: "University Affiliation",
          description: "Select your university or academic affiliation.",
          type: EventFormQuestionType.SingleChoice,
          required: true,
          enabled: true,
          isSystem: true,
          systemKey: "affiliation",
          order: 4,
          options: JSON.stringify(defaultOpts),
        },
      });
    }
  }

  private async ensureGenderSystemQuestion(formId: string) {
    await this.prisma.eventFormQuestion.upsert({
      where: { formId_systemKey: { formId, systemKey: "gender" } },
      update: {
        title: "Gender",
        description: "Required for event registration.",
        type: EventFormQuestionType.SingleChoice,
        options: JSON.stringify(["MALE", "FEMALE"]),
        required: true,
        enabled: true,
        isSystem: true,
      },
      create: {
        formId,
        title: "Gender",
        description: "Required for event registration.",
        type: EventFormQuestionType.SingleChoice,
        options: JSON.stringify(["MALE", "FEMALE"]),
        required: true,
        enabled: true,
        order: 4,
        isSystem: true,
        systemKey: "gender",
      },
    });
  }

  async getEventForm(eventId: string, isPublic = false) {
    const event = await this.prisma.event.findUnique({
      where: { id: eventId },
      include: {
        form: {
          include: {
            questions: {
              where: isPublic ? { enabled: true } : undefined,
              orderBy: { order: "asc" },
            },
          },
        },
      },
    });

    if (!event) throw new NotFoundException(`Event not found: ${eventId}`);

    if (isPublic) {
      if (event.status !== EventStatus.Published) {
        throw new BadRequestException("This event is not currently open for registration.");
      }
      if (!event.registrationFormEnabled) {
        return {
          eventId: event.id,
          eventTitle: event.title,
          eventLocation: event.location,
          startDate: event.startDate.toISOString(),
          endDate: event.endDate?.toISOString() || null,
          coverImage: event.coverImage,
          themeConfig: readEventThemeConfig(event.themeConfig),
          formId: null,
          title: event.title,
          description: event.description,
          isPublished: false,
          registrationFormEnabled: false,
          audienceMode: event.audienceMode,
          seatingMode: event.seatingMode,
          venueSnapshot: event.venueSnapshot,
          questions: [],
        };
      }
      if (!event.form || !event.form.isPublished) {
        throw new BadRequestException("The registration form for this event is not published.");
      }
      const now = new Date();
      if (event.registrationOpenAt && now < event.registrationOpenAt) {
        throw new BadRequestException("Registration for this event has not opened yet.");
      }
      if (event.registrationCloseAt && now > event.registrationCloseAt) {
        throw new BadRequestException("Registration for this event is now closed.");
      }
    }

    if (!event.form) {
      throw new NotFoundException("This event has no registration form. Use the Invitations tab to issue tickets directly.");
    }

    if (!isPublic) {
      await this.ensureMandatorySystemQuestions(event.form.id);
      await this.prisma.eventFormQuestion.updateMany({
        where: { formId: event.form.id, systemKey: { in: ["studentId", "fullName", "email"] } },
        data: { required: true, enabled: true, isSystem: true },
      });
    }

    // Backfill older event forms and keep this system question immutable/required.
    await this.ensureGenderSystemQuestion(event.form.id);
    const formQuestions = await this.prisma.eventFormQuestion.findMany({
      where: { formId: event.form.id, ...(isPublic ? { enabled: true } : {}) },
      orderBy: { order: "asc" },
    });

    const registrationConfig = await this.getRegistrationConfig();
    const universityName = registrationConfig.universityName || "University";
    // Public registration exposes active choices only; the backend independently validates them.
    const faculties = registrationConfig.allFaculties.filter((faculty) => faculty.isActive);
    const academicLevels = registrationConfig.allAcademicLevels
      .filter((level) => level.isActive)
      .sort((a, b) => a.order - b.order);

    const affQuestion = formQuestions.find((q) => q.systemKey === "affiliation");
    const configuredAffiliationOptions = parseAffiliationOptions(
      affQuestion?.options,
      universityName,
      event.audienceMode,
      isPublic,
    );

    return {
      eventId: event.id,
      eventTitle: event.title,
      eventLocation: event.location,
      startDate: event.startDate.toISOString(),
      endDate: event.endDate?.toISOString() || null,
      coverImage: event.coverImage,
      themeConfig: readEventThemeConfig(event.themeConfig),
      formId: event.form.id,
      registrationFormEnabled: event.registrationFormEnabled,
      title: event.form.title,
      description: event.form.description,
      isPublished: event.form.isPublished,
      audienceMode: event.audienceMode,
      seatingMode: event.seatingMode,
      venueSnapshot: event.venueSnapshot,
      universityName,
      faculties,
      academicLevels,
      affiliationOptions: configuredAffiliationOptions,
      questions: formQuestions.map((q) => {
        let opts = q.options ? parseJsonField(q.options) : [];
        if (q.systemKey === "affiliation") {
          opts = configuredAffiliationOptions;
        }
        return {
          id: q.id,
          title: q.title,
          description: q.description,
          type: q.type,
          options: opts,
          required: ["studentId", "fullName", "email", "gender", "affiliation"].includes(q.systemKey || "")
            ? true
            : q.required,
          order: q.order,
          enabled: q.enabled,
          isSystem: q.isSystem,
          systemKey: q.systemKey,
        };
      }),
    };
  }

  async updateEventForm(eventId: string, dto: UpdateEventFormDto, userId: string) {
    const event = await this.prisma.event.findUnique({
      where: { id: eventId },
      include: { form: { include: { questions: true } } },
    });
    if (!event || !event.form) throw new NotFoundException(`Event form not found: ${eventId}`);
    await this.ensureGenderSystemQuestion(event.form.id);

    const existingQuestions = await this.prisma.eventFormQuestion.findMany({
      where: { formId: event.form.id },
      orderBy: { order: "asc" },
    });
    const existingQuestionMap = new Map(existingQuestions.map((q) => [q.id, q]));
    const canonicalSystemMap = new Map<string, typeof existingQuestions[0]>();
    for (const q of existingQuestions) {
      if (q.systemKey) {
        canonicalSystemMap.set(q.systemKey, q);
      }
    }

    // 1. Strict Question ID and System Question Validation
    for (const q of dto.questions) {
      if (q.id) {
        const existingQ = existingQuestionMap.get(q.id);
        if (!existingQ) {
          throw new BadRequestException(`Question ID "${q.id}" does not exist in this event's form.`);
        }
        if (existingQ.isSystem || existingQ.systemKey) {
          // If referencing an existing system question, its systemKey must not be changed
          if (q.systemKey && q.systemKey !== existingQ.systemKey) {
            throw new BadRequestException(
              `Cannot reassign system key of question "${q.id}" from "${existingQ.systemKey}" to "${q.systemKey}".`,
            );
          }
        } else {
          // An ordinary existing question cannot be transformed into a system question
          if (q.isSystem || q.systemKey) {
            throw new BadRequestException(
              `Ordinary question "${existingQ.title}" cannot be changed into a system field.`,
            );
          }
        }
      } else {
        // Questions without an existing ID cannot declare isSystem or systemKey
        if (q.isSystem || q.systemKey) {
          throw new BadRequestException(
            `Cannot create new system fields. Only canonical Student ID, Full Name, and Contact Email fields are permitted.`,
          );
        }
      }
    }

    // 2. Ensure all canonical system questions remain present in the payload and are required/enabled
    const sysStudent = dto.questions.find((q) => q.systemKey === "studentId" || (q.id && canonicalSystemMap.get("studentId")?.id === q.id));
    const sysName = dto.questions.find((q) => q.systemKey === "fullName" || (q.id && canonicalSystemMap.get("fullName")?.id === q.id));
    const sysEmail = dto.questions.find((q) => q.systemKey === "email" || (q.id && canonicalSystemMap.get("email")?.id === q.id));

    if (!sysStudent || !sysName || !sysEmail) {
      throw new BadRequestException(
        "Form must contain all mandatory identity fields (Student ID, Full Name, Contact Email).",
      );
    }
    // Canonical system field required/enabled properties are enforced from the database below.
    // Ignore stale payload values so legacy forms cannot become impossible to save/publish.

    const regConfig = await this.getRegistrationConfig();
    const universityName = regConfig?.universityName || "Obour University for Science and Technology";

    let validatedAffiliationOptions: EventAffiliationOption[] | null = null;
    if (dto.affiliationOptions && Array.isArray(dto.affiliationOptions) && dto.affiliationOptions.length > 0) {
      validatedAffiliationOptions = validateAffiliationOptions(dto.affiliationOptions, universityName);
    }

    // 2. Validate options for choice question types
    for (const q of dto.questions) {
      if (
        (
          [
            EventFormQuestionType.SingleChoice,
            EventFormQuestionType.MultiChoice,
            EventFormQuestionType.Dropdown,
          ] as EventFormQuestionType[]
        ).includes(q.type)
      ) {
        if (q.systemKey === "affiliation") {
          if (!validatedAffiliationOptions && q.options && Array.isArray(q.options) && q.options.length > 0) {
            validatedAffiliationOptions = validateAffiliationOptions(q.options, universityName);
          }
        } else {
          const cleanOpts = (q.options || [])
            .map((o) => (typeof o === "string" ? o.trim() : String(o?.label || o?.name || "").trim()))
            .filter(Boolean);
          if (cleanOpts.length === 0) {
            throw new BadRequestException(`Choice question "${q.title}" must provide at least one option.`);
          }
        }
      }
    }

    // 3. Update form and replace/upsert questions safely
    await this.prisma.$transaction(async (tx) => {
      await tx.eventForm.update({
        where: { eventId },
        data: {
          title: dto.title !== undefined ? dto.title.trim() : event.form?.title,
          description: dto.description !== undefined ? dto.description.trim() : event.form?.description,
          isPublished: dto.isPublished !== undefined ? dto.isPublished : event.form?.isPublished,
        },
      });

      const incomingQuestionIds = new Set(dto.questions.filter((q) => q.id).map((q) => q.id!));

      // Remove non-system questions absent from incoming list
      for (const oldQ of existingQuestions) {
        if (!incomingQuestionIds.has(oldQ.id) && !oldQ.isSystem) {
          await tx.eventFormQuestion.delete({ where: { id: oldQ.id } });
        }
      }

      // Upsert questions
      for (let i = 0; i < dto.questions.length; i++) {
        const q = dto.questions[i];
        let optionsJson = q.options && q.options.length ? JSON.stringify(q.options) : null;
        if (q.systemKey === "affiliation" && validatedAffiliationOptions) {
          optionsJson = JSON.stringify(validatedAffiliationOptions);
        }

        if (q.id && existingQuestionMap.has(q.id)) {
          const oldQ = existingQuestionMap.get(q.id)!;
          if (oldQ.systemKey === "affiliation" && validatedAffiliationOptions) {
            optionsJson = JSON.stringify(validatedAffiliationOptions);
          }

          await tx.eventFormQuestion.update({
            where: { id: q.id },
            data: {
              title: (oldQ.isSystem || oldQ.systemKey) ? oldSystemTitle(oldQ.systemKey, q.title) : q.title.trim(),
              description: q.description?.trim() || null,
              type: (oldQ.isSystem || oldQ.systemKey) ? oldQ.type : q.type,
              options: optionsJson,
              required: (oldQ.isSystem || oldQ.systemKey) ? true : q.required,
              order: i,
              enabled: (oldQ.isSystem || oldQ.systemKey) ? true : (q.enabled !== undefined ? q.enabled : true),
            },
          });
        } else {
          // Pure new custom question — never system
          await tx.eventFormQuestion.create({
            data: {
              formId: event.form!.id,
              title: q.title.trim(),
              description: q.description?.trim() || null,
              type: q.type,
              options: optionsJson,
              required: q.required,
              order: i,
              enabled: q.enabled !== undefined ? q.enabled : true,
              isSystem: false,
              systemKey: null,
            },
          });
        }
      }

      // If affiliation question wasn't part of dto.questions but validatedAffiliationOptions was provided
      if (validatedAffiliationOptions && !dto.questions.some((q) => q.systemKey === "affiliation")) {
        const affQ = existingQuestions.find((q) => q.systemKey === "affiliation");
        if (affQ) {
          await tx.eventFormQuestion.update({
            where: { id: affQ.id },
            data: { options: JSON.stringify(validatedAffiliationOptions) },
          });
        }
      }
    });

    function oldSystemTitle(key: string | undefined, currentTitle: string) {
      if (key === "studentId") return "Student ID";
      if (key === "fullName") return "Full Name";
      if (key === "email") return "Contact Email";
      if (key === "gender") return "Gender";
      if (key === "affiliation") return "University Affiliation";
      return currentTitle.trim();
    }

    await this.audit.logAction({
      actorId: userId,
      actor: "Staff",
      action: "event.form.update",
      target: `EventForm:${event.form.id}`,
    });

    return this.getEventForm(eventId);
  }

  async submitEventForm(eventId: string, dto: SubmitEventFormDto, currentUserId?: string) {
    const event = await this.prisma.event.findUnique({
      where: { id: eventId },
      include: {
        form: {
          include: {
            questions: {
              where: { enabled: true },
              orderBy: { order: "asc" },
            },
          },
        },
      },
    });

    if (!event) throw new NotFoundException(`Event not found: ${eventId}`);
    if (event.status !== EventStatus.Published) {
      throw new BadRequestException("This event is not currently accepting registrations.");
    }
    if (event.registrationFormEnabled === false) {
      throw new BadRequestException("This event does not use a public registration form. Invitations are managed by the event team.");
    }
    if (!event.form || !event.form.isPublished) {
      throw new BadRequestException("The registration form for this event is not published.");
    }

    const now = new Date();
    if (event.registrationOpenAt && now < event.registrationOpenAt) {
      throw new BadRequestException("Registration has not opened yet.");
    }
    if (event.registrationCloseAt && now > event.registrationCloseAt) {
      throw new BadRequestException("Registration is closed for this event.");
    }

    const registrationConfig = await this.getRegistrationConfig();
    const universityName = registrationConfig.universityName || "University";

    const rawStudentId = (dto.studentId || "").trim();
    const rawCustomCode = (dto.customCode || "").trim();
    const fullName = dto.fullName.trim();
    const email = dto.email.trim().toLowerCase();
    const rawAffiliation = (dto.affiliation || "").trim();
    const rawNationalId = (dto.nationalId || "").trim();
    const rawIdCardKey = (dto.idCardStorageKey || "").trim();
    const rawGender = (dto.gender || "").trim().toUpperCase();
    const rawFaculty = (dto.faculty || "").trim();
    const rawAcademicYear = (dto.academicYear || "").trim();
    const rawInstitution = (dto.institution || "").trim();

    if (rawInstitution.length > 255) {
      throw new BadRequestException("University / Institution name cannot exceed 255 characters.");
    }

    const affiliationQuestion = event.form?.questions?.find((q) => q.systemKey === "affiliation");
    const configuredAffiliationOptions = parseAffiliationOptions(
      affiliationQuestion?.options,
      universityName,
      event.audienceMode,
      true,
    );

    let matchedOption: EventAffiliationOption | undefined;
    if (rawAffiliation) {
      matchedOption = configuredAffiliationOptions.find(
        (o) =>
          o.id.toLowerCase() === rawAffiliation.toLowerCase() ||
          o.label.toLowerCase() === rawAffiliation.toLowerCase() ||
          (o.type === "INTERNAL" && (rawAffiliation.toUpperCase() === "INTERNAL" || rawAffiliation.toLowerCase() === universityName.toLowerCase())) ||
          (o.type === "EXTERNAL" && (rawAffiliation.toUpperCase() === "OTHER" || rawAffiliation.toUpperCase() === "EXTERNAL"))
      );
    } else {
      if (rawStudentId) {
        matchedOption = configuredAffiliationOptions.find((o) => o.type === "INTERNAL");
      } else if (rawCustomCode) {
        matchedOption = configuredAffiliationOptions.find((o) => o.type === "CUSTOM_ACADEMIC");
      } else if (rawNationalId) {
        matchedOption = configuredAffiliationOptions.find((o) => o.type === "EXTERNAL");
      }
    }

    if (!matchedOption || !matchedOption.enabled) {
      throw new BadRequestException("Please select a valid affiliation option.");
    }

    const isInternal = matchedOption.type === "INTERNAL";
    const isCustomAcademic = matchedOption.type === "CUSTOM_ACADEMIC";
    const isExternal = matchedOption.type === "EXTERNAL";

    if (event.audienceMode === EventAudienceMode.UNIVERSITY_ONLY && !isInternal) {
      throw new BadRequestException("This event is open to university students only.");
    }

    let isVerifiedInternal = false;

    if (isInternal) {
      if (!rawStudentId) {
        throw new BadRequestException("Student ID is required for university attendees.");
      }

      if (currentUserId) {
        const authUser = await this.prisma.user.findUnique({
          where: { id: currentUserId },
          include: { role: true },
        });
        if (authUser && isStudentUser(authUser)) {
          if (!authUser.studentCode || !authUser.studentCode.trim()) {
            throw new BadRequestException(
              "Your account is classified as a student but has no official Student ID on file. Please update your profile.",
            );
          }
          if (authUser.studentCode.trim().toLowerCase() !== rawStudentId.toLowerCase()) {
            throw new BadRequestException(
              `Supplied Student ID "${rawStudentId}" does not match your account's official Student ID ("${authUser.studentCode}").`,
            );
          }
          isVerifiedInternal = true;
        } else {
          isVerifiedInternal = false;
        }
      } else {
        // Match a verified Student account by both Student ID and email first.
        // Pending/unverified accounts and non-student accounts are not authoritative
        // for binding a public event registration to a registered student email.
        const matchedStudent = await this.prisma.user.findFirst({
          where: {
            studentCode: rawStudentId,
            email,
            deletedAt: null,
          },
          select: {
            id: true,
            email: true,
            emailVerifiedAt: true,
            registrationAccountType: true,
            role: { select: { category: true } },
          },
        });

        if (matchedStudent && matchedStudent.emailVerifiedAt && isStudentUser(matchedStudent)) {
          isVerifiedInternal = true;
        } else {
          // Only a verified student account can reserve the Student ID/email pairing.
          // A pending email-verification account must not permanently block the real
          // student, and stale Student IDs on non-student accounts must not be treated
          // as student identity records.
          const existingCodeUser = matchedStudent || await this.prisma.user.findFirst({
            where: {
              studentCode: rawStudentId,
              deletedAt: null,
            },
            select: {
              id: true,
              email: true,
              emailVerifiedAt: true,
              registrationAccountType: true,
              role: { select: { category: true } },
            },
          });

          const isRegisteredStudentAccount =
            Boolean(existingCodeUser?.emailVerifiedAt) && isStudentAccount(existingCodeUser);

          if (isRegisteredStudentAccount && existingCodeUser && existingCodeUser.email.trim().toLowerCase() !== email) {
            throw new BadRequestException(
              "Supplied Student ID is associated with a different registered student email address.",
            );
          }

          // A verified email alone does not make an unapproved/pending account
          // eligible for university-only registration. An assigned Student role is
          // still required to verify internal status.
          isVerifiedInternal = false;
        }
      }

      if (!isVerifiedInternal && event.audienceMode === EventAudienceMode.UNIVERSITY_ONLY) {
        throw new BadRequestException(
          "This event is open to verified university students only. Your student identity could not be verified.",
        );
      }

      if (rawFaculty || rawAcademicYear) {
        if (!rawFaculty || !rawAcademicYear) {
          throw new BadRequestException("Faculty and academic year are required for university attendees.");
        }
        const expectedPrefix = resolveStudentIdPrefix(
          rawFaculty,
          rawAcademicYear,
          registrationConfig.allFaculties,
          registrationConfig.allAcademicLevels,
        );
        const formatCheck = validateStudentIdFormat(rawStudentId, expectedPrefix);
        if (!formatCheck.valid) {
          throw new BadRequestException(formatCheck.error);
        }
      }
    } else if (isExternal) {
      if (!rawNationalId) {
        throw new BadRequestException("National ID is required for external attendees.");
      }
      const cleanedNationalId = rawNationalId.replace(/[\s-]/g, "");
      if (!/^\d{14}$/.test(cleanedNationalId)) {
        throw new BadRequestException("National ID Number must be exactly 14 digits.");
      }
      if (!rawIdCardKey) {
        throw new BadRequestException("Identity card image upload is required for external attendees.");
      }
      if (!rawInstitution) {
        throw new BadRequestException("University / Institution name is required for external participants.");
      }
    } else if (isCustomAcademic) {
      if (!rawCustomCode) {
        throw new BadRequestException(`${matchedOption.codeLabel || "Student / Member Code"} is required.`);
      }
      if (rawCustomCode.length > 100) {
        throw new BadRequestException("Custom code cannot exceed 100 characters.");
      }
      if (/[\x00-\x1F\x7F]/.test(rawCustomCode)) {
        throw new BadRequestException("Custom code contains invalid characters.");
      }

      // Validate allowed faculties if configured for this affiliation
      if (matchedOption.faculties && matchedOption.faculties.length > 0) {
        if (!rawFaculty) {
          throw new BadRequestException("Please select your faculty / department.");
        }
        if (!matchedOption.faculties.includes(rawFaculty)) {
          throw new BadRequestException(`"${rawFaculty}" is not an accepted faculty for ${matchedOption.label}.`);
        }
      }

      // Validate allowed academic years if configured for this affiliation
      if (matchedOption.academicYears && matchedOption.academicYears.length > 0) {
        if (!rawAcademicYear) {
          throw new BadRequestException("Please select your academic year.");
        }
        if (!matchedOption.academicYears.includes(rawAcademicYear)) {
          throw new BadRequestException(`"${rawAcademicYear}" is not an accepted academic year for ${matchedOption.label}.`);
        }
      }
    }

    const cleanedNationalId = rawNationalId ? rawNationalId.replace(/[\s-]/g, "") : null;

    if (rawGender && !["MALE", "FEMALE"].includes(rawGender)) {
      throw new BadRequestException("Please select Male or Female to complete event registration.");
    }
    if (event.seatingMode === EventSeatingMode.GENDER_SEPARATED && (!rawGender || !["MALE", "FEMALE"].includes(rawGender))) {
      throw new BadRequestException("Please select Male or Female to complete event registration.");
    }

    // Validate answers against form questions
    const questions = event.form?.questions || [];
    const answerMap = new Map<string, any>();
    if (dto.answers) {
      for (const a of dto.answers) {
        answerMap.set(a.questionId, a.answer);
      }
    }

    const phoneQuestion = questions.find((q) => q.systemKey === "phone");
    const rawPhone = (dto.phone || (phoneQuestion ? answerMap.get(phoneQuestion.id) : null) || answerMap.get("phone") || "").trim();
    if (phoneQuestion || dto.phone) {
      if (!rawPhone) {
        throw new BadRequestException("Phone Number is required.");
      }
    }

    const answerRecords: Prisma.EventSubmissionAnswerCreateWithoutSubmissionInput[] = [];

    for (const q of questions) {
      let val = answerMap.get(q.id);
      if (q.systemKey === "studentId") val = isInternal ? rawStudentId : "";
      if (q.systemKey === "fullName") val = fullName;
      if (q.systemKey === "email") val = email;
      if (q.systemKey === "phone") val = rawPhone;
      if (q.systemKey === "affiliation") val = matchedOption.label;
      if (q.systemKey === "gender") val = rawGender || "";

      const isEmpty =
        val === undefined ||
        val === null ||
        val === "" ||
        (Array.isArray(val) && val.length === 0);

      const isRequired =
        q.systemKey === "studentId"
          ? isInternal
          : q.systemKey === "gender"
          ? true
          : q.required;

      if (isRequired && isEmpty) {
        throw new BadRequestException(`Field "${q.title}" is required.`);
      }

      if (!isEmpty) {
        const strVal = Array.isArray(val) ? val.join(", ") : String(val).trim();
        const opts: string[] = q.options ? JSON.parse(q.options) : [];

        switch (q.type) {
          case EventFormQuestionType.Email:
            if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(strVal)) {
              throw new BadRequestException(`Field "${q.title}" must be a valid email address.`);
            }
            break;
          case EventFormQuestionType.Phone:
            if (!/^(01[0125][0-9]{8}|\+201[0125][0-9]{8}|\+?[0-9\s-]{8,20})$/.test(strVal)) {
              throw new BadRequestException(`Field "${q.title}" must be a valid phone number.`);
            }
            break;
          case EventFormQuestionType.Number:
            if (isNaN(Number(strVal))) {
              throw new BadRequestException(`Field "${q.title}" must be a valid number.`);
            }
            break;
          case EventFormQuestionType.Date:
            if (isNaN(Date.parse(strVal))) {
              throw new BadRequestException(`Field "${q.title}" must be a valid date.`);
            }
            break;
          case EventFormQuestionType.SingleChoice:
          case EventFormQuestionType.Dropdown:
            if (opts.length > 0 && !opts.includes(strVal) && q.systemKey !== "affiliation") {
              throw new BadRequestException(`Invalid option selected for "${q.title}".`);
            }
            break;
          case EventFormQuestionType.MultiChoice: {
            const selected = Array.isArray(val)
              ? val
              : strVal.split(",").map((s) => s.trim()).filter(Boolean);
            if (opts.length > 0 && selected.some((s) => !opts.includes(s))) {
              throw new BadRequestException(`Invalid option selected for "${q.title}".`);
            }
            break;
          }
          case EventFormQuestionType.YesNo: {
            const lower = strVal.toLowerCase();
            if (!["yes", "no", "true", "false"].includes(lower)) {
              throw new BadRequestException(`Field "${q.title}" must be Yes or No.`);
            }
            break;
          }
          default:
            break;
        }
      }

      answerRecords.push({
        questionId: q.id,
        questionTitle: q.title,
        questionType: q.type,
        options: q.options,
        required: isRequired,
        order: q.order,
        isSystem: q.isSystem,
        systemKey: q.systemKey,
        answer: !isEmpty ? (Array.isArray(val) ? JSON.stringify(val) : String(val)) : "",
      });
    }

    if (isCustomAcademic && rawCustomCode) {
      answerRecords.push({
        questionTitle: matchedOption.codeLabel || "Student / Member Code",
        questionType: EventFormQuestionType.ShortText,
        required: true,
        order: 1,
        isSystem: true,
        systemKey: "customCode",
        answer: rawCustomCode,
      });
    }

    const result = await this.prisma.$transaction(async (tx) => {
      const locked = await tx.$queryRawUnsafe<Array<{
        id: string;
        status: string;
        capacity: number | null;
        autoApproveUniversityStudents: boolean;
        audienceMode: EventAudienceMode;
        universityCapacity: number | null;
        externalCapacity: number | null;
        venueSnapshot: string | null;
        seatingMode: EventSeatingMode;
        seatOrderingMode: EventSeatOrderingMode;
        seatAssignmentTiming: EventSeatAssignmentTiming;
        genderSeatingConfig: string | null;
        registrationOpenAt: Date | null;
        registrationCloseAt: Date | null;
      }>>(
        "SELECT id, status, capacity, autoApproveUniversityStudents, audienceMode, universityCapacity, externalCapacity, venueSnapshot, seatingMode, seatOrderingMode, seatAssignmentTiming, genderSeatingConfig, registrationOpenAt, registrationCloseAt FROM `Event` WHERE id = ? FOR UPDATE",
        eventId,
      );
      const ev = locked[0];
      if (!ev) throw new NotFoundException(`Event not found: ${eventId}`);
      if (ev.status !== EventStatus.Published) {
        throw new BadRequestException("This event is not currently accepting registrations.");
      }

      const txNow = new Date();
      if (ev.registrationOpenAt && txNow < ev.registrationOpenAt) {
        throw new BadRequestException("Registration has not opened yet.");
      }
      if (ev.registrationCloseAt && txNow > ev.registrationCloseAt) {
        throw new BadRequestException("Registration is closed for this event.");
      }

      if (ev.audienceMode === EventAudienceMode.UNIVERSITY_ONLY && !isInternal) {
        throw new BadRequestException("This event is open to university students only.");
      }

      const form = await tx.eventForm.findUnique({
        where: { eventId },
        select: { isPublished: true },
      });
      if (!form || !form.isPublished) {
        throw new BadRequestException("The registration form for this event is not published.");
      }

      let dupSub: any = null;
      let dupTicket: any = null;
      let dupNational: any = null;

      // Check for idempotent replay by the same attendee (same studentId/nationalId/customCode and same email)
      if (isInternal) {
        dupTicket = await tx.eventTicket.findFirst({
          where: { eventId, studentId: rawStudentId, status: EventTicketStatus.Active },
        });
        dupSub = await tx.eventSubmission.findUnique({
          where: { eventId_studentId: { eventId, studentId: rawStudentId } },
        });

        if (dupTicket && dupTicket.email && dupTicket.email.trim().toLowerCase() === email.toLowerCase()) {
          return {
            submission: dupSub || ({ id: dupTicket.submissionId || dupTicket.id, studentId: rawStudentId, affiliation: "INTERNAL" } as any),
            isExternal: false,
            isPendingReview: false,
            isIdempotentReplay: true,
            ticket: dupTicket,
            notification: null,
            allocatedSeatNumber: dupTicket.seatNumber,
          };
        }

        if (dupSub && dupSub.email && dupSub.email.trim().toLowerCase() === email.toLowerCase()) {
          if (dupSub.status === EventSubmissionStatus.Pending) {
            return {
              submission: dupSub,
              isExternal: false,
              isPendingReview: true,
              isIdempotentReplay: true,
              ticket: null,
              notification: null,
              allocatedSeatNumber: null,
            };
          }
        }
      } else if (isExternal) {
        dupNational = cleanedNationalId
          ? await tx.eventSubmission.findFirst({
              where: { eventId, nationalId: cleanedNationalId },
            })
          : null;

        if (dupNational && dupNational.email && dupNational.email.trim().toLowerCase() === email.toLowerCase()) {
          if (dupNational.status === EventSubmissionStatus.Pending) {
            return {
              submission: dupNational,
              isExternal: true,
              isPendingReview: true,
              isIdempotentReplay: true,
              ticket: null,
              notification: null,
              allocatedSeatNumber: null,
            };
          }
          if (dupNational.status === EventSubmissionStatus.Accepted) {
            const existingTicket = await tx.eventTicket.findFirst({
              where: { eventId, submissionId: dupNational.id, status: EventTicketStatus.Active },
            });
            if (existingTicket) {
              return {
                submission: dupNational,
                isExternal: true,
                isPendingReview: false,
                isIdempotentReplay: true,
                ticket: existingTicket,
                notification: null,
                allocatedSeatNumber: existingTicket.seatNumber,
              };
            }
          }
        }
      } else if (isCustomAcademic) {
        dupSub = await tx.eventSubmission.findFirst({
          where: {
            eventId,
            affiliation: matchedOption.id,
            customCode: rawCustomCode,
          },
        });

        if (dupSub && dupSub.email && dupSub.email.trim().toLowerCase() === email.toLowerCase()) {
          if (dupSub.status === EventSubmissionStatus.Pending) {
            return {
              submission: dupSub,
              isExternal: true,
              isPendingReview: true,
              isIdempotentReplay: true,
              ticket: null,
              notification: null,
              allocatedSeatNumber: null,
            };
          }
          if (dupSub.status === EventSubmissionStatus.Accepted) {
            const existingTicket = await tx.eventTicket.findFirst({
              where: { eventId, submissionId: dupSub.id, status: EventTicketStatus.Active },
            });
            if (existingTicket) {
              return {
                submission: dupSub,
                isExternal: true,
                isPendingReview: false,
                isIdempotentReplay: true,
                ticket: existingTicket,
                notification: null,
                allocatedSeatNumber: existingTicket.seatNumber,
              };
            }
          }
        }
      }

      // One email can receive only one event registration/invitation. Check every source while holding the event lock.
      const [priorTicketsByEmail, priorSubmissionsByEmail, priorNotificationsByEmail] = await Promise.all([
        tx.eventTicket.findMany({ where: { eventId }, select: { email: true } }),
        tx.eventSubmission.findMany({ where: { eventId }, select: { email: true } }),
        tx.eventNotification.findMany({ where: { eventId }, select: { recipientEmail: true } }),
      ]);
      const emailAlreadyUsed = [
        ...((priorTicketsByEmail || []).map((row) => row?.email).filter((x): x is string => Boolean(x))),
        ...((priorSubmissionsByEmail || []).map((row) => row?.email).filter((x): x is string => Boolean(x))),
        ...((priorNotificationsByEmail || []).map((row) => row?.recipientEmail).filter((x): x is string => Boolean(x))),
      ].some((usedEmail) => usedEmail.trim().toLowerCase() === email.toLowerCase());
      if (emailAlreadyUsed) {
        throw new ConflictException("This email has already been registered or invited for this event.");
      }

      // Check duplicates
      if (isInternal) {
        if (dupSub) {
          throw new ConflictException(
            `A registration with Student ID "${rawStudentId}" already exists for this event.`,
          );
        }

        if (dupTicket) {
          throw new ConflictException(
            `A ticket with Student ID "${rawStudentId}" has already been issued for this event.`,
          );
        }
      } else if (isExternal) {
        if (dupNational) {
          throw new ConflictException(
            `A registration with this National ID already exists for this event.`,
          );
        }
      } else if (isCustomAcademic) {
        if (dupSub) {
          throw new ConflictException(
            `A registration with code "${rawCustomCode}" already exists for ${matchedOption.label}.`,
          );
        }
      }

      // Capacity checks
      if (ev.capacity !== null) {
        const activeCount = await tx.eventTicket.count({
          where: { eventId, status: EventTicketStatus.Active },
        });
        if (activeCount >= ev.capacity) {
          throw new BadRequestException("This event has reached its maximum attendee capacity.");
        }
      }

      if (isInternal && ev.universityCapacity !== null) {
        const univCount = await tx.eventTicket.count({
          where: { eventId, status: EventTicketStatus.Active, affiliation: "INTERNAL" },
        });
        if (univCount >= ev.universityCapacity) {
          throw new BadRequestException("University student capacity has been reached for this event.");
        }
      }

      if (!isInternal && ev.externalCapacity !== null) {
        const extCount = await tx.eventTicket.count({
          where: { eventId, status: EventTicketStatus.Active, affiliation: { not: "INTERNAL" } },
        });
        if (extCount >= ev.externalCapacity) {
          throw new BadRequestException("External attendee capacity has been reached for this event.");
        }
      }

      const requiresReview = !isInternal || !isVerifiedInternal || ev.autoApproveUniversityStudents === false;
      if (requiresReview) {
        // External applicants, custom academic, and unverified internal claims always require approval. Verified university applicants follow the event-level toggle.
        const submission = await tx.eventSubmission.create({
          data: {
            eventId,
            studentId: isInternal ? rawStudentId : null,
            customCode: isCustomAcademic ? rawCustomCode : null,
            affiliation: isInternal ? "INTERNAL" : matchedOption.id,
            institution: isCustomAcademic
              ? (rawInstitution || matchedOption.label)
              : (isExternal ? rawInstitution : (rawInstitution || universityName)),
            nationalId: isExternal ? cleanedNationalId : null,
            idCardStorageKey: isExternal ? rawIdCardKey : null,
            idCardOriginalName: null,
            idCardMimeType: null,
            faculty: isExternal ? null : rawFaculty || null,
            academicYear: isExternal ? null : rawAcademicYear || null,
            gender: rawGender || null,
            fullName,
            email,
            phone: rawPhone,
            userId: currentUserId || null,
            status: EventSubmissionStatus.Pending,
            answers: { create: answerRecords },
          },
        });

        return {
          submission,
          isExternal: !isInternal,
          isPendingReview: true,
          ticket: null,
          notification: null,
          allocatedSeatNumber: null,
        };
      }

      // Internal university attendee -> Automatic ticket issuance & seat allocation
      const submission = await tx.eventSubmission.create({
        data: {
          eventId,
          studentId: rawStudentId,
          affiliation: "INTERNAL",
          institution: rawInstitution || universityName,
          gender: rawGender || null,
          faculty: rawFaculty || null,
          academicYear: rawAcademicYear || null,
          fullName,
          email,
          phone: rawPhone,
          userId: currentUserId || null,
          status: EventSubmissionStatus.Accepted,
          reviewedAt: new Date(),
          answers: {
            create: answerRecords,
          },
        },
      });

      const ticket = await tx.eventTicket.create({
        data: {
          eventId,
          source: EventTicketSource.FORM_SUBMISSION,
          submissionId: submission.id,
          attendeeType: EventAttendeeType.STUDENT,
          studentId: rawStudentId,
          ticketCode: rawStudentId,
          fullName,
          email,
          phone: rawPhone,
          userId: currentUserId || null,
          status: EventTicketStatus.Active,
          seatNumber: null,
          affiliation: "INTERNAL",
          institution: rawInstitution || universityName,
          gender: rawGender || null,
        },
      });

      let allocatedSeatNumber: string | null = null;
      if (
        ev.seatAssignmentTiming !== EventSeatAssignmentTiming.ON_CHECK_IN &&
        ev.seatingMode &&
        ev.seatingMode !== EventSeatingMode.NONE &&
        ev.venueSnapshot
      ) {
        const snapshot = parseJsonField(ev.venueSnapshot);
        if (snapshot?.hasSeatLayout !== false) {
          const alloc = await this.seatAllocation.allocateSeatInTx(tx, eventId, ticket.id, rawGender || null);
          if (alloc) {
            allocatedSeatNumber = alloc.seatNumber;
            await tx.eventTicket.update({
              where: { id: ticket.id },
              data: { seatNumber: allocatedSeatNumber },
            });
          }
        }
      }

      const notification = await tx.eventNotification.create({
        data: {
          eventId,
          submissionId: submission.id,
          ticketId: ticket.id,
          recipientEmail: email,
          type: EventNotificationType.ACCEPTANCE,
          status: EventNotificationStatus.PENDING,
          idempotencyKey: `submission-${submission.id}-acceptance`,
        },
      });

      return {
        submission,
        isExternal: false,
        isPendingReview: false,
        ticket,
        notification,
        allocatedSeatNumber,
      };
    });

    if (!(result as any).isIdempotentReplay) {
      if (result.submission) {
        await this.audit.logAction({
          actor: fullName,
          action: "event.submission.create",
          target: `EventSubmission:${result.submission.id}`,
          metadata: JSON.stringify({
            eventId,
            studentId: result.submission.studentId,
            email,
            affiliation: result.submission.affiliation,
          }),
        });
      }

      if (!result.isPendingReview && result.notification && this.emailQueue?.add) {
        try {
          await this.emailQueue.add(
            "send-acceptance-email",
            {
              eventId,
              submissionId: result.submission?.id,
              ticketId: result.ticket!.id,
              notificationId: result.notification.id,
              email,
              fullName,
              studentId: rawStudentId,
              ticketCode: rawStudentId,
              seatNumber: result.allocatedSeatNumber,
            },
            {
              jobId: `notif-${result.notification.id}`,
              removeOnComplete: true,
              removeOnFail: false,
            },
          );
        } catch (err: any) {
          this.logger.error(`Failed to dispatch initial acceptance email for ${result.submission?.id}: ${err.message}`);
        }
      }
    }

    if (result.isPendingReview) {
      return {
        success: true,
        submissionId: result.submission?.id,
        status: EventSubmissionStatus.Pending,
        isPendingReview: true,
        ticket: null,
        qrPayload: null,
        qrDataUrl: null,
        message: (result as any).isIdempotentReplay
          ? (result.isExternal
              ? "External registration is already submitted and is pending review."
              : "University registration is already submitted and is pending administrative approval.")
          : (result.isExternal
              ? "External registration submitted successfully and is pending review."
              : "University registration submitted successfully and is pending administrative approval."),
      };
    }

    const qrPayload = result.ticket?.ticketCode || rawStudentId;
    let qrDataUrl: string | null = null;
    try {
      qrDataUrl = await this.qr.generateDataUrl(qrPayload);
    } catch (err: any) {
      this.logger.error(`Failed to generate QR data URL for ticket ${qrPayload}: ${err.message}`);
    }

    return {
      success: true,
      submissionId: result.submission?.id || result.ticket?.submissionId || result.ticket?.id,
      ticketCode: qrPayload,
      seatNumber: result.allocatedSeatNumber || result.ticket?.seatNumber || null,
      status: EventSubmissionStatus.Accepted,
      message: (result as any).isIdempotentReplay
        ? "Registration already confirmed! Here is your ticket."
        : "Registration confirmed! Your ticket has been issued.",
      ticket: result.ticket
        ? {
            id: result.ticket.id,
            ticketCode: qrPayload,
            seatNumber: result.allocatedSeatNumber || result.ticket.seatNumber || null,
            status: result.ticket.status,
            fullName: result.ticket.fullName,
            email: result.ticket.email,
          }
        : null,
      qrPayload,
      qrDataUrl,
    };
  }

  // ==========================================
  // 3. SUBMISSIONS REVIEW & TICKET ISSUANCE
  // ==========================================

  async getEventSubmissions(
    eventId: string,
    query: { status?: EventSubmissionStatus; search?: string; page?: number; limit?: number },
    hasIdentityReview = false,
  ) {
    const page = Math.max(1, Number(query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(query.limit) || 20));
    const skip = (page - 1) * limit;

    const where: Prisma.EventSubmissionWhereInput = { eventId };

if (query.status) {
  const rawStatus = String(query.status).trim();

  const normalizedStatus = Object.values(EventSubmissionStatus).find(
    (status) => status.toLowerCase() === rawStatus.toLowerCase(),
  );

  if (!normalizedStatus) {
    throw new BadRequestException(
      `Invalid submission status. Allowed values: ${Object.values(
        EventSubmissionStatus,
      ).join(", ")}`,
    );
  }

  where.status = normalizedStatus;
}
    if (query.search) {
      const s = query.search.trim();
      where.OR = [
        { fullName: { contains: s } },
        { studentId: { contains: s } },
        { email: { contains: s } },
      ];
    }

    const [total, submissions, regConfig, eventForm] = await Promise.all([
      this.prisma.eventSubmission.count({ where }),
      this.prisma.eventSubmission.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: "desc" },
        include: {
          reviewedBy: { select: { id: true, name: true } },
          ticket: true,
          answers: { orderBy: { order: "asc" } },
        },
      }),
      this.getRegistrationConfig(),
      this.prisma.eventForm.findUnique({
        where: { eventId },
        include: { questions: { where: { systemKey: "affiliation" } } },
      }),
    ]);

    const universityName = regConfig.universityName || "Obour University for Science and Technology";
    const affQuestion = eventForm?.questions?.[0];
    const configuredOptions = parseAffiliationOptions(
      affQuestion?.options,
      universityName,
      undefined,
      false,
    );

    return {
      data: submissions.map((s) => {
        const isInternal = s.affiliation === "INTERNAL" || (!s.affiliation && Boolean(s.studentId));
        const matchedOpt = configuredOptions.find((o) => o.id === s.affiliation);
        const affiliationType: EventAffiliationType = matchedOpt?.type || (isInternal ? "INTERNAL" : "EXTERNAL");
        const affiliationKey = s.affiliation || (isInternal ? "INTERNAL" : "OTHER");
        const affiliationLabel = getAffiliationDisplayLabel(affiliationKey, configuredOptions, universityName);
        const customCode = (s as any).customCode || s.answers?.find((a) => a.systemKey === "customCode")?.answer || null;

        return {
          id: s.id,
          studentId: s.studentId,
          customCode,
          fullName: s.fullName,
          email: s.email,
          phone: s.phone,
          affiliation: affiliationKey,
          affiliationLabel,
          affiliationType,
          isExternal: !isInternal,
          institution: s.institution || (!isInternal ? "External Institution" : universityName),
          faculty: s.faculty,
          academicYear: s.academicYear,
          nationalId: hasIdentityReview
            ? s.nationalId
            : (s.nationalId ? `${s.nationalId.slice(0, 3)}*****${s.nationalId.slice(-2)}` : null),
          hasIdCard: hasIdentityReview ? Boolean(s.idCardStorageKey) : false,
          gender: s.gender,
          seatNumber: s.ticket?.seatNumber || null,
          status: s.status,
          reviewedAt: s.reviewedAt?.toISOString() || null,
          reviewedBy: s.reviewedBy?.name || null,
          rejectionReason: s.rejectionReason,
          createdAt: s.createdAt.toISOString(),
          hasTicket: Boolean(s.ticket && s.ticket.status === EventTicketStatus.Active),
          ticketCode: s.ticket?.ticketCode || null,
          answers: (s.answers || []).map((a) => ({
            id: a.id,
            questionTitle: a.questionTitle,
            questionType: a.questionType,
            answer: a.answer,
          })),
        };
      }),
      meta: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  async reviewSubmission(
    eventId: string,
    submissionId: string,
    dto: ReviewSubmissionDto,
    reviewerId: string,
  ) {
    let createdTicketId: string | null = null;
    let createdNotificationId: string | null = null;
    let submissionEmailData: {
      email: string;
      fullName: string;
      studentId: string;
      status: EventSubmissionStatus;
      isStatusChanged: boolean;
      ticketCode?: string;
      seatNumber?: string | null;
    } | null = null;

    const updatedSubmission = await this.prisma.$transaction(async (tx) => {
      // 1. Lock the Event row first to serialize concurrent admissions, reviews, and lifecycle changes
      const lockedEvent = await tx.$queryRawUnsafe<Array<{
        id: string;
        status: string;
        capacity: number | null;
        audienceMode: EventAudienceMode;
        universityCapacity: number | null;
        externalCapacity: number | null;
        venueSnapshot: string | null;
        seatingMode: EventSeatingMode;
        seatOrderingMode: EventSeatOrderingMode;
        seatAssignmentTiming: EventSeatAssignmentTiming;
        genderSeatingConfig: string | null;
      }>>(
        "SELECT id, status, capacity, audienceMode, universityCapacity, externalCapacity, venueSnapshot, seatingMode, seatOrderingMode, seatAssignmentTiming, genderSeatingConfig FROM `Event` WHERE id = ? FOR UPDATE",
        eventId,
      );
      const ev = lockedEvent[0];
      if (!ev) throw new NotFoundException(`Event not found: ${eventId}`);
      if (ev.status !== EventStatus.Published) {
        throw new BadRequestException(
          `Cannot review submissions for an event with status ${ev.status}. Event must be Published.`,
        );
      }

      // 2. Re-read the Submission inside the transaction
      const sub = await tx.eventSubmission.findUnique({
        where: { id: submissionId },
        include: { ticket: true },
      });

      if (!sub || sub.eventId !== eventId) {
        throw new NotFoundException(`Submission not found: ${submissionId}`);
      }

      // 3. Evaluate current persisted status
      if (sub.status === dto.status) {
        // Idempotent: status has not changed
        submissionEmailData = {
          email: sub.email,
          fullName: sub.fullName,
          studentId: sub.studentId || "",
          status: sub.status,
          isStatusChanged: false,
        };
        createdTicketId = sub.ticket?.id || null;
        return sub;
      }

      // Enforce valid state machine transitions:
      // Allowed: Pending -> Accepted, Pending -> Rejected
      // Terminal states (Accepted, Rejected) cannot be reversed through the ordinary review endpoint
      if (sub.status !== EventSubmissionStatus.Pending) {
        throw new BadRequestException(
          `Cannot change submission status from ${sub.status} to ${dto.status}. Terminal review states cannot be reversed.`,
        );
      }

      submissionEmailData = {
        email: sub.email,
        fullName: sub.fullName,
        studentId: sub.studentId || "",
        status: dto.status,
        isStatusChanged: true,
      };

      if (dto.status === EventSubmissionStatus.Accepted) {
        // Enforce total capacity under the Event lock
        if (ev.capacity !== null) {
          const activeCount = await tx.eventTicket.count({
            where: { eventId, status: EventTicketStatus.Active },
          });
          if (activeCount >= ev.capacity) {
            throw new BadRequestException("This event has reached its maximum attendee capacity.");
          }
        }

        // Category capacity checks
        if (sub.affiliation !== "INTERNAL" && ev.externalCapacity !== null) {
          const extCount = await tx.eventTicket.count({
            where: { eventId, status: EventTicketStatus.Active, affiliation: { not: "INTERNAL" } },
          });
          if (extCount >= ev.externalCapacity) {
            throw new BadRequestException("External attendee capacity has been reached for this event.");
          }
        }
        if (sub.affiliation === "INTERNAL" && ev.universityCapacity !== null) {
          const univCount = await tx.eventTicket.count({
            where: { eventId, status: EventTicketStatus.Active, affiliation: "INTERNAL" },
          });
          if (univCount >= ev.universityCapacity) {
            throw new BadRequestException("University student capacity has been reached for this event.");
          }
        }

        // Prevent duplicate tickets if studentId present
        if (sub.studentId) {
          const conflict = await tx.eventTicket.findFirst({
            where: {
              eventId,
              ticketCode: sub.studentId,
              status: EventTicketStatus.Active,
              NOT: { submissionId: sub.id },
            },
          });
          if (conflict) {
            throw new ConflictException(
              `An active ticket with Student ID "${sub.studentId}" already exists for this event.`,
            );
          }
        }

        const isInternalSub = sub.affiliation === "INTERNAL" || (!sub.affiliation && Boolean(sub.studentId));
        const subCustomCode = (sub as any).customCode || (sub as any).answers?.find((a: any) => a.systemKey === "customCode")?.answer || null;
        const ticketCode =
          sub.studentId ||
          (sub as any).ticket?.ticketCode ||
          (subCustomCode
            ? `ACAD-${subCustomCode.slice(0, 16).toUpperCase().replace(/[^A-Z0-9]/g, "")}-${randomUUID().substring(0, 4).toUpperCase()}`
            : `GUEST-${randomUUID().substring(0, 8).toUpperCase()}`);

        // Create or activate ticket.
        await tx.eventSubmission.update({
          where: { id: submissionId },
          data: {
            status: EventSubmissionStatus.Accepted,
            reviewedById: reviewerId,
            reviewedAt: new Date(),
            rejectionReason: null,
          },
        });

        // Create or activate ticket.
        const ticket = await tx.eventTicket.upsert({
          where: { submissionId: sub.id },
          update: {
            status: EventTicketStatus.Active,
            ticketCode,
            studentId: sub.studentId,
            customCode: subCustomCode,
            fullName: sub.fullName,
            email: sub.email,
            phone: sub.phone,
            affiliation: sub.affiliation || (sub.studentId ? "INTERNAL" : "OTHER"),
            institution: sub.institution,
            faculty: sub.faculty,
            academicYear: sub.academicYear,
            gender: sub.gender,
          },
          create: {
            eventId,
            source: EventTicketSource.FORM_SUBMISSION,
            submissionId: sub.id,
            attendeeType: isInternalSub ? EventAttendeeType.STUDENT : EventAttendeeType.NON_STUDENT,
            studentId: sub.studentId,
            customCode: subCustomCode,
            ticketCode,
            fullName: sub.fullName,
            email: sub.email,
            phone: sub.phone,
            userId: sub.userId,
            status: EventTicketStatus.Active,
            seatNumber: null,
            affiliation: sub.affiliation || (sub.studentId ? "INTERNAL" : "OTHER"),
            institution: sub.institution,
            faculty: sub.faculty,
            academicYear: sub.academicYear,
            gender: sub.gender,
          },
        });
        createdTicketId = ticket.id;

        // Allocate seat if configured and not already assigned
        let allocatedSeatNumber = ticket.seatNumber;
        if (
          ev.seatAssignmentTiming !== EventSeatAssignmentTiming.ON_CHECK_IN &&
          !allocatedSeatNumber &&
          ev.seatingMode &&
          ev.seatingMode !== EventSeatingMode.NONE &&
          ev.venueSnapshot
        ) {
          const snapshot = parseJsonField(ev.venueSnapshot);
          if (snapshot?.hasSeatLayout !== false && snapshot?.layoutData) {
            const alloc = await this.seatAllocation.allocateSeatInTx(tx, eventId, ticket.id, sub.gender || null);
            if (alloc) {
              allocatedSeatNumber = alloc.seatNumber;
              await tx.eventTicket.update({
                where: { id: ticket.id },
                data: { seatNumber: allocatedSeatNumber },
              });
            }
          }
        }

        submissionEmailData = {
          ...submissionEmailData,
          ticketCode,
          seatNumber: allocatedSeatNumber,
        };

        // Durably record notification intent inside transaction with stable idempotency key
        const notification = await tx.eventNotification.upsert({
          where: { idempotencyKey: `submission-${sub.id}-acceptance` },
          create: {
            eventId,
            submissionId: sub.id,
            ticketId: ticket.id,
            recipientEmail: sub.email,
            type: EventNotificationType.ACCEPTANCE,
            status: EventNotificationStatus.PENDING,
            idempotencyKey: `submission-${sub.id}-acceptance`,
          },
          update: {
            ticketId: ticket.id,
            recipientEmail: sub.email,
          },
        });
        createdNotificationId = notification.id;
      } else {
        // Rejected
        await tx.eventSubmission.update({
          where: { id: submissionId },
          data: {
            status: EventSubmissionStatus.Rejected,
            reviewedById: reviewerId,
            reviewedAt: new Date(),
            rejectionReason: dto.rejectionReason || null,
          },
        });

        if (sub.ticket) {
          await this.seatAllocation.releaseSeatInTx(tx, sub.ticket.id);
          await tx.eventTicket.update({
            where: { id: sub.ticket.id },
            data: { status: EventTicketStatus.Revoked, seatNumber: null },
          });
        }

        // Durably record notification intent inside transaction with stable idempotency key
        const notification = await tx.eventNotification.upsert({
          where: { idempotencyKey: `submission-${sub.id}-rejection` },
          create: {
            eventId,
            submissionId: sub.id,
            ticketId: null,
            recipientEmail: sub.email,
            type: EventNotificationType.REJECTION,
            status: EventNotificationStatus.PENDING,
            idempotencyKey: `submission-${sub.id}-rejection`,
          },
          update: {
            recipientEmail: sub.email,
          },
        });
        createdNotificationId = notification.id;
      }

      return tx.eventSubmission.findUnique({
        where: { id: submissionId },
        include: { ticket: true },
      });
    });

    // Enqueue notification outside transaction only if status actually changed
    if (submissionEmailData && (submissionEmailData as any).isStatusChanged) {
      const emailSettings = await this.prisma.eventEmailSettings.findUnique({
        where: { eventId },
      });

      if (dto.status === EventSubmissionStatus.Accepted) {
        if (!emailSettings?.sendAcceptanceEmail) {
          if (createdNotificationId) {
            try {
              await this.prisma.eventNotification.update({
                where: { id: createdNotificationId },
                data: {
                  status: EventNotificationStatus.FAILED,
                  lastError: "Email delivery disabled for event (sendAcceptanceEmail is false)",
                },
              });
            } catch {}
          }
          if (createdTicketId) {
            try {
              await this.prisma.eventTicket.update({
                where: { id: createdTicketId },
                data: { invitationError: "Email delivery disabled for event" },
              });
            } catch {}
          }
        } else {
          const dispatchToken = randomUUID();
          const jobId = `accept-email-${submissionId}`;
          try {
            if (createdNotificationId) {
              const claim = await this.prisma.eventNotification.updateMany({
                where: { id: createdNotificationId, status: EventNotificationStatus.PENDING, deliveryClaimToken: null },
                data: { status: EventNotificationStatus.DISPATCHED, dispatchToken, dispatchedAt: new Date(), jobId, lastError: null },
              });
              if (claim.count !== 1) throw new Error("Could not claim acceptance notification before queue insertion.");
            }
            await this.emailQueue.add(
              "send-acceptance-email",
              {
                eventId,
                submissionId,
                ticketId: createdTicketId,
                notificationId: createdNotificationId,
                email: (submissionEmailData as any).email,
                fullName: (submissionEmailData as any).fullName,
                studentId: (submissionEmailData as any).studentId,
                ticketCode: (submissionEmailData as any).ticketCode,
                seatNumber: (submissionEmailData as any).seatNumber,
                dispatchToken,
              },
              {
                jobId,
                attempts: 3,
                backoff: { type: "exponential", delay: 3000 },
                removeOnComplete: true,
              },
            );
            if (createdNotificationId) {
              try {
                await this.prisma.eventNotification.updateMany({
                  where: { id: createdNotificationId, status: EventNotificationStatus.PENDING },
                  data: {
                    status: EventNotificationStatus.DISPATCHED,
                    dispatchToken,
                    dispatchedAt: new Date(),
                    jobId,
                    lastError: null,
                  },
                });
              } catch {}
            }
          } catch (queueErr: any) {
            this.logger.error(`Failed to queue acceptance email for submission ${submissionId}: ${queueErr.message}`);
            if (createdNotificationId) {
              try {
                await this.prisma.eventNotification.updateMany({
                  where: {
                    id: createdNotificationId,
                    dispatchToken,
                    status: EventNotificationStatus.DISPATCHED,
                    deliveryClaimToken: null,
                  },
                  data: {
                    status: EventNotificationStatus.FAILED,
                    lastError: `Queue dispatch error: ${queueErr.message}`,
                  },
                });
              } catch {}
            }
            if (createdTicketId) {
              try {
                await this.prisma.eventTicket.update({
                  where: { id: createdTicketId },
                  data: { invitationError: `Queue dispatch error: ${queueErr.message}` },
                });
              } catch {}
            }
          }
        }
      } else if (dto.status === EventSubmissionStatus.Rejected) {
        if (!emailSettings?.sendRejectionEmail) {
          if (createdNotificationId) {
            try {
              await this.prisma.eventNotification.update({
                where: { id: createdNotificationId },
                data: {
                  status: EventNotificationStatus.FAILED,
                  lastError: "Email delivery disabled for event (sendRejectionEmail is false)",
                },
              });
            } catch {}
          }
        } else {
          const dispatchToken = randomUUID();
          const jobId = `reject-email-${submissionId}`;
          try {
            if (createdNotificationId) {
              const claim = await this.prisma.eventNotification.updateMany({
                where: { id: createdNotificationId, status: EventNotificationStatus.PENDING, deliveryClaimToken: null },
                data: { status: EventNotificationStatus.DISPATCHED, dispatchToken, dispatchedAt: new Date(), jobId, lastError: null },
              });
              if (claim.count !== 1) throw new Error("Could not claim rejection notification before queue insertion.");
            }
            await this.emailQueue.add(
              "send-rejection-email",
              {
                eventId,
                submissionId,
                notificationId: createdNotificationId,
                email: (submissionEmailData as any).email,
                fullName: (submissionEmailData as any).fullName,
                studentId: (submissionEmailData as any).studentId,
                dispatchToken,
              },
              {
                jobId,
                attempts: 3,
                backoff: { type: "exponential", delay: 3000 },
                removeOnComplete: true,
              },
            );
            if (createdNotificationId) {
              try {
                await this.prisma.eventNotification.updateMany({
                  where: { id: createdNotificationId, status: EventNotificationStatus.PENDING },
                  data: {
                    status: EventNotificationStatus.DISPATCHED,
                    dispatchToken,
                    dispatchedAt: new Date(),
                    jobId,
                    lastError: null,
                  },
                });
              } catch {}
            }
          } catch (queueErr: any) {
            this.logger.error(`Failed to queue rejection email for submission ${submissionId}: ${queueErr.message}`);
            if (createdNotificationId) {
              try {
                await this.prisma.eventNotification.updateMany({
                  where: {
                    id: createdNotificationId,
                    dispatchToken,
                    status: EventNotificationStatus.DISPATCHED,
                    deliveryClaimToken: null,
                  },
                  data: {
                    status: EventNotificationStatus.FAILED,
                    lastError: `Queue dispatch error: ${queueErr.message}`,
                  },
                });
              } catch {}
            }
          }
        }
      }

      await this.audit.logAction({
        actorId: reviewerId,
        actor: "Staff",
        action: "event.submission.review",
        target: `EventSubmission:${submissionId}`,
        metadata: JSON.stringify({ status: dto.status, rejectionReason: dto.rejectionReason }),
      });
    }

    return updatedSubmission;
  }

  // ==========================================
  // 4. CUSTOM INVITATIONS
  // ==========================================

  async getInvitationAudienceOptions(eventId: string) {
    const [roles, levels] = await Promise.all([
      this.prisma.role.findMany({
        select: { id: true, name: true },
        orderBy: { name: "asc" },
      }),
      this.prisma.communityLevel.findMany({
        select: {
          id: true,
          name: true,
          isPrivate: true,
          subgroups: {
            where: { status: "Active" },
            select: { id: true, name: true },
            orderBy: { name: "asc" },
          },
        },
        orderBy: { name: "asc" },
      }),
    ]);

    return { roles, levels };
  }

  async createCustomInvitation(eventId: string, dto: CreateCustomInvitationDto, userId: string) {
    const email = dto.email.trim().toLowerCase();
    const fullName = dto.fullName.trim();
    if (!fullName || !email) throw new BadRequestException("Name and email are required.");

    let ticketCode: string;
    let studentId: string | null = null;
    if (dto.attendeeType === EventAttendeeType.STUDENT) {
      if (!dto.studentId?.trim()) throw new BadRequestException("Student ID is required for student invitations.");
      studentId = dto.studentId.trim();
      ticketCode = studentId;
    } else {
      ticketCode = `GUEST-${randomBytes(6).toString("hex").toUpperCase()}`;
    }

    const eventPreCheck = await this.prisma.event.findUnique({
      where: { id: eventId },
      select: { id: true, status: true },
    });
    if (!eventPreCheck) throw new NotFoundException(`Event not found: ${eventId}`);
    if (eventPreCheck.status !== EventStatus.Published) {
      throw new BadRequestException(`Cannot issue invitations for an event with status ${eventPreCheck.status}. The event must be Published first.`);
    }

    const normalizedGender = dto.gender?.trim().toUpperCase() || null;
    const affiliation = dto.attendeeType === EventAttendeeType.STUDENT ? "INTERNAL" : "OTHER";
    const result = await this.prisma.$transaction(async (tx) => {
      const lockedEvent = await tx.$queryRawUnsafe<Array<{
        id: string;
        status: string;
        capacity: number | null;
        audienceMode: EventAudienceMode;
        universityCapacity: number | null;
        externalCapacity: number | null;
        seatingMode: EventSeatingMode;
        venueSnapshot: unknown;
        seatAssignmentTiming: EventSeatAssignmentTiming;
      }>>(
        "SELECT id, status, capacity, audienceMode, universityCapacity, externalCapacity, seatingMode, venueSnapshot, seatAssignmentTiming FROM `Event` WHERE id = ? FOR UPDATE",
        eventId,
      );
      const ev = lockedEvent[0];
      if (!ev) throw new NotFoundException(`Event not found: ${eventId}`);
      if (ev.status !== EventStatus.Published) {
        throw new BadRequestException(`Cannot issue invitations for an event with status ${ev.status}. The event must be Published first.`);
      }
      if (ev.audienceMode === EventAudienceMode.UNIVERSITY_ONLY && dto.attendeeType !== EventAttendeeType.STUDENT) {
        throw new BadRequestException("This event is configured for university students only.");
      }
      if (ev.seatingMode === EventSeatingMode.GENDER_SEPARATED && !normalizedGender) {
        throw new BadRequestException("Gender is required for gender-separated seating.");
      }

      // Event row lock serializes this check with registration and other invitation paths.
      const [ticketEmails, submissionEmails, notificationEmails] = await Promise.all([
        tx.eventTicket.findMany({ where: { eventId }, select: { email: true } }),
        tx.eventSubmission.findMany({ where: { eventId }, select: { email: true } }),
        tx.eventNotification.findMany({ where: { eventId }, select: { recipientEmail: true } }),
      ]);
      const usedEmails = new Set<string>([
        ...((ticketEmails || []).map((row) => row.email.trim().toLowerCase())),
        ...((submissionEmails || []).map((row) => row.email.trim().toLowerCase())),
        ...((notificationEmails || []).map((row) => row.recipientEmail.trim().toLowerCase())),
      ]);
      if (usedEmails.has(email)) {
        throw new ConflictException("This email has already been registered or invited for this event.");
      }

      const activeCount = await tx.eventTicket.count({ where: { eventId, status: EventTicketStatus.Active } });
      if (ev.capacity !== null && activeCount >= ev.capacity) {
        throw new BadRequestException("This event has reached its maximum attendee capacity.");
      }
      const categoryCapacity = dto.attendeeType === EventAttendeeType.STUDENT ? ev.universityCapacity : ev.externalCapacity;
      if (categoryCapacity !== null) {
        const categoryCount = await tx.eventTicket.count({
          where: { eventId, status: EventTicketStatus.Active, affiliation },
        });
        if (categoryCount >= categoryCapacity) {
          throw new BadRequestException(dto.attendeeType === EventAttendeeType.STUDENT
            ? "University student capacity has been reached for this event."
            : "External attendee capacity has been reached for this event.");
        }
      }

      const existingTicket = await tx.eventTicket.findUnique({ where: { eventId_ticketCode: { eventId, ticketCode } } });
      if (existingTicket) {
        throw new ConflictException(`A ticket with identifier "${ticketCode}" already exists for this event.`);
      }

      const createdTicket = await tx.eventTicket.create({
        data: {
          eventId,
          source: EventTicketSource.CUSTOM_INVITATION,
          attendeeType: dto.attendeeType,
          studentId,
          ticketCode,
          fullName,
          email,
          phone: dto.phone?.trim() || null,
          status: EventTicketStatus.Active,
          affiliation,
          institution: dto.institution?.trim() || (dto.attendeeType === EventAttendeeType.STUDENT ? "Obour University for Science and Technology" : null),
          gender: normalizedGender,
        },
      });

      let seatNumber: string | null = null;
      if (
        ev.seatAssignmentTiming !== EventSeatAssignmentTiming.ON_CHECK_IN &&
        ev.seatingMode !== EventSeatingMode.NONE
      ) {
        const snapshot = parseJsonField(ev.venueSnapshot);
        if (snapshot?.hasSeatLayout !== false && snapshot?.layoutData) {
          const allocation = await this.seatAllocation.allocateSeatInTx(tx, eventId, createdTicket.id, normalizedGender);
          if (!allocation) throw new BadRequestException("A seat could not be assigned for this event.");
          seatNumber = allocation.seatNumber;
          await tx.eventTicket.update({ where: { id: createdTicket.id }, data: { seatNumber } });
        }
      }

      const notification = await tx.eventNotification.create({
        data: {
          eventId,
          ticketId: createdTicket.id,
          recipientEmail: email,
          type: EventNotificationType.INVITATION,
          status: EventNotificationStatus.PENDING,
          idempotencyKey: `ticket-${createdTicket.id}-invitation`,
        },
      });

      return { ticket: { ...createdTicket, seatNumber }, notificationId: notification.id };
    });

    const ticket = result.ticket;
    const notificationId = result.notificationId;
    const emailSettings = await this.prisma.eventEmailSettings.findUnique({ where: { eventId } });
    if (emailSettings?.sendInvitationEmail) {
      const dispatchToken = randomUUID();
      const jobId = `custom-invite-email-${ticket.id}`;
      try {
        const dispatchClaim = await this.prisma.eventNotification.updateMany({
          where: { id: notificationId, status: EventNotificationStatus.PENDING, deliveryClaimToken: null },
          data: { status: EventNotificationStatus.DISPATCHED, dispatchToken, dispatchedAt: new Date(), jobId, lastError: null },
        });
        if (dispatchClaim.count !== 1) throw new Error("Could not claim notification for dispatch before queue insertion.");
        await this.emailQueue.add(
          "send-invitation-email",
          {
            eventId,
            ticketId: ticket.id,
            notificationId,
            email,
            fullName,
            studentId,
            ticketCode,
            seatNumber: ticket.seatNumber,
            gender: ticket.gender,
            dispatchToken,
          },
          { jobId, attempts: 3, backoff: { type: "exponential", delay: 3000 }, removeOnComplete: true },
        );
      } catch (queueErr: any) {
        this.logger.error(`Failed to queue invitation email for ticket ${ticket.id}: ${queueErr.message}`);
        const markedFailed = await this.prisma.eventNotification.updateMany({
          where: { id: notificationId, dispatchToken, status: EventNotificationStatus.DISPATCHED, deliveryClaimToken: null },
          data: { status: EventNotificationStatus.FAILED, lastError: `Queue dispatch error: ${queueErr.message}` },
        });
        if (markedFailed.count > 0) {
          await this.prisma.eventTicket.update({ where: { id: ticket.id }, data: { invitationError: `Queue dispatch error: ${queueErr.message}` } });
        }
      }
    } else {
      await this.prisma.eventNotification.updateMany({
        where: { id: notificationId, status: { not: EventNotificationStatus.SENT } },
        data: { status: EventNotificationStatus.FAILED, lastError: "Email delivery disabled for event (sendInvitationEmail is false)" },
      });
      await this.prisma.eventTicket.update({ where: { id: ticket.id }, data: { invitationError: "Email delivery disabled for event" } });
    }

    await this.audit.logAction({
      actorId: userId,
      actor: "Staff",
      action: "event.invitation.custom",
      target: `EventTicket:${ticket.id}`,
      metadata: JSON.stringify({ eventId, attendeeType: dto.attendeeType, ticketCode, email, seatNumber: ticket.seatNumber }),
    });
    return ticket;
  }

  // ==========================================
  // 5. BULK EMAIL INVITATIONS
  // ==========================================

  async resolveBulkAudience(eventId: string, audience: BulkInvitationAudienceDto) {
    const whereConditions: Prisma.UserWhereInput[] = [];
    if (audience.userIds?.length) whereConditions.push({ id: { in: audience.userIds } });
    if (audience.levelIds?.length) whereConditions.push({ levelId: { in: audience.levelIds } });
    if (audience.subgroupIds?.length) whereConditions.push({ subgroupId: { in: audience.subgroupIds } });
    if (audience.roleIds?.length) whereConditions.push({ roleId: { in: audience.roleIds } });

    if (!whereConditions.length) {
      return { totalRecipients: 0, studentsCount: 0, nonStudentsCount: 0, alreadyInvitedCount: 0, recipients: [] };
    }

    const users = await this.prisma.user.findMany({
      where: { deletedAt: null, status: "Active", emailVerifiedAt: { not: null }, OR: whereConditions },
      select: {
        id: true,
        name: true,
        email: true,
        studentCode: true,
        phone: true,
        gender: true,
        username: true,
        role: { select: { name: true, category: true } },
        level: { select: { id: true, name: true } },
      },
      orderBy: { name: "asc" },
    });

    const [existingTickets, existingSubmissions, existingNotifications] = await Promise.all([
      this.prisma.eventTicket.findMany({ where: { eventId }, select: { userId: true, email: true } }),
      this.prisma.eventSubmission.findMany({ where: { eventId }, select: { email: true } }),
      this.prisma.eventNotification.findMany({ where: { eventId }, select: { recipientEmail: true } }),
    ]);
    const ticketUserIds = new Set((existingTickets || []).map((t) => t.userId).filter((x): x is string => Boolean(x)));
    const usedEmails = new Set<string>([
      ...((existingTickets || []).map((row) => row.email.trim().toLowerCase())),
      ...((existingSubmissions || []).map((row) => row.email.trim().toLowerCase())),
      ...((existingNotifications || []).map((row) => row.recipientEmail.trim().toLowerCase())),
    ]);
    const selectedEmailSet = new Set<string>();
    let studentsCount = 0;
    let nonStudentsCount = 0;
    let alreadyInvitedCount = 0;

    const recipients = users.map((u) => {
      const isStudent = isStudentUser(u);
      if (isStudent) studentsCount++;
      else nonStudentsCount++;
      const email = u.email.trim().toLowerCase();
      const alreadyHasTicket = ticketUserIds.has(u.id) || usedEmails.has(email) || selectedEmailSet.has(email);
      selectedEmailSet.add(email);
      if (alreadyHasTicket) alreadyInvitedCount++;
      return {
        id: u.id,
        name: u.name,
        email: u.email,
        phone: u.phone || null,
        studentCode: u.studentCode || null,
        gender: u.gender || null,
        isStudent,
        role: u.role?.name || "Member",
        level: u.level?.name || null,
        alreadyHasTicket,
      };
    });

    return { totalRecipients: recipients.length, studentsCount, nonStudentsCount, alreadyInvitedCount, recipients };
  }

  async dispatchBulkInvitations(eventId: string, audience: BulkInvitationAudienceDto, userId: string) {
    const event = await this.prisma.event.findUnique({ where: { id: eventId } });
    if (!event) throw new NotFoundException(`Event not found: ${eventId}`);
    if (event.status !== EventStatus.Published) {
      throw new BadRequestException(
        `Cannot dispatch invitations for an event with status ${event.status}. The event must be Published first.`,
      );
    }

    const resolved = await this.resolveBulkAudience(eventId, audience);
    const eligibleRecipients = resolved.recipients.filter((r) => !r.alreadyHasTicket);

    if (!eligibleRecipients.length) {
      return {
        dispatchedCount: 0,
        skippedCount: resolved.alreadyInvitedCount,
        message: "No new recipients to invite (all selected users already have tickets).",
      };
    }

    // Retrieve event email settings to check sendInvitationEmail toggle
    const emailSettings = await this.prisma.eventEmailSettings.findUnique({
      where: { eventId },
    });
    const shouldSendEmail = emailSettings ? emailSettings.sendInvitationEmail : true;

    const result = await this.prisma.$transaction(async (tx) => {
      const lockedEvent = await tx.$queryRawUnsafe<Array<{
        id: string; status: string; capacity: number | null; audienceMode: EventAudienceMode;
        universityCapacity: number | null; externalCapacity: number | null; seatingMode: EventSeatingMode;
        venueSnapshot: unknown; seatAssignmentTiming: EventSeatAssignmentTiming;
      }>>(
        "SELECT id, status, capacity, audienceMode, universityCapacity, externalCapacity, seatingMode, venueSnapshot, seatAssignmentTiming FROM `Event` WHERE id = ? FOR UPDATE",
        eventId,
      );
      const ev = lockedEvent[0];
      if (!ev) throw new NotFoundException(`Event not found: ${eventId}`);
      if (ev.status !== EventStatus.Published) {
        throw new BadRequestException(`Cannot dispatch invitations for an event with status ${ev.status}. The event must be Published first.`);
      }

      // Re-check all event email sources while holding the event row lock. Registration and individual invites use the same lock.
      const [allTickets, allSubmissions, allNotifications] = await Promise.all([
        tx.eventTicket.findMany({ where: { eventId }, select: { email: true, userId: true, affiliation: true, status: true } }),
        tx.eventSubmission.findMany({ where: { eventId }, select: { email: true } }),
        tx.eventNotification.findMany({ where: { eventId }, select: { recipientEmail: true } }),
      ]);
      const usedEmails = new Set<string>([
        ...((allTickets || []).map((t) => t.email.trim().toLowerCase())),
        ...((allSubmissions || []).map((sub) => sub.email.trim().toLowerCase())),
        ...((allNotifications || []).map((n) => n.recipientEmail.trim().toLowerCase())),
      ]);
      const activeTickets = (allTickets || []).filter((t) => t.status === EventTicketStatus.Active);
      const totalActive = activeTickets.length;
      let universityActive = activeTickets.filter((t) => t.affiliation === "INTERNAL").length;
      let externalActive = activeTickets.filter((t) => t.affiliation === "OTHER").length;
      let allocatedTotal = totalActive;
      let skippedDuplicateEmailCount = 0;
      let missingStudentIdCount = 0;
      let audienceModeSkippedCount = 0;
      let capacityExceededCount = 0;
      const seenEmails = new Set<string>();
      const createdTickets: any[] = [];

      for (const rec of eligibleRecipients) {
        const normalizedEmail = rec.email.trim().toLowerCase();
        if (usedEmails.has(normalizedEmail) || seenEmails.has(normalizedEmail)) {
          skippedDuplicateEmailCount++;
          continue;
        }
        seenEmails.add(normalizedEmail);

        if (rec.isStudent && !rec.studentCode) {
          missingStudentIdCount++;
          continue;
        }
        if (ev.audienceMode === EventAudienceMode.UNIVERSITY_ONLY && !rec.isStudent) {
          audienceModeSkippedCount++;
          continue;
        }
        if (ev.seatingMode === EventSeatingMode.GENDER_SEPARATED && !["MALE", "FEMALE"].includes(String(rec.gender || "").toUpperCase())) {
          throw new BadRequestException(`Gender is missing for ${rec.name}. Update the member profile before issuing gender-separated seating invitations.`);
        }
        if (ev.capacity !== null && allocatedTotal >= ev.capacity) {
          capacityExceededCount++;
          continue;
        }
        if (rec.isStudent && ev.universityCapacity !== null && universityActive >= ev.universityCapacity) {
          capacityExceededCount++;
          continue;
        }
        if (!rec.isStudent && ev.externalCapacity !== null && externalActive >= ev.externalCapacity) {
          capacityExceededCount++;
          continue;
        }

        const attendeeType = rec.isStudent ? EventAttendeeType.STUDENT : EventAttendeeType.NON_STUDENT;
        const studentId = rec.isStudent ? rec.studentCode! : null;
        const ticketCode = rec.isStudent ? studentId! : `GUEST-${randomBytes(6).toString("hex").toUpperCase()}`;
        const priorTicketCode = await tx.eventTicket.findUnique({ where: { eventId_ticketCode: { eventId, ticketCode } }, select: { id: true } });
        if (priorTicketCode) {
          skippedDuplicateEmailCount++;
          continue;
        }
        const affiliation = rec.isStudent ? "INTERNAL" : "OTHER";
        const ticket = await tx.eventTicket.create({
          data: {
            eventId,
            source: EventTicketSource.BULK_INVITATION,
            attendeeType,
            studentId,
            ticketCode,
            fullName: rec.name,
            email: normalizedEmail,
            phone: rec.phone || null,
            userId: rec.id,
            status: EventTicketStatus.Active,
            affiliation,
            gender: rec.gender ? String(rec.gender).trim().toUpperCase() : null,
          },
        });

        let seatNumber: string | null = null;
        if (
          ev.seatAssignmentTiming !== EventSeatAssignmentTiming.ON_CHECK_IN &&
          ev.seatingMode !== EventSeatingMode.NONE
        ) {
          const snapshot = parseJsonField(ev.venueSnapshot);
          if (snapshot?.hasSeatLayout !== false) {
            const allocation = await this.seatAllocation.allocateSeatInTx(tx, eventId, ticket.id, rec.gender || null);
            if (!allocation) throw new BadRequestException(`Could not assign a seat for ${rec.name}.`);
            seatNumber = allocation.seatNumber;
            await tx.eventTicket.update({ where: { id: ticket.id }, data: { seatNumber } });
          }
        }
        createdTickets.push({ ...ticket, seatNumber });
        usedEmails.add(normalizedEmail);
        allocatedTotal++;
        if (rec.isStudent) universityActive++;
        else externalActive++;
      }

      return {
        createdTickets,
        dispatchedCount: createdTickets.length,
        skippedCount: resolved.alreadyInvitedCount + skippedDuplicateEmailCount + missingStudentIdCount + audienceModeSkippedCount + capacityExceededCount,
        duplicateEmailCount: skippedDuplicateEmailCount,
        missingStudentIdCount,
        audienceModeSkippedCount,
        capacityExceededCount,
      };
    });

    if (result.createdTickets.length > 0) {
      const notifs = await Promise.all(
        result.createdTickets.map((t) =>
          this.prisma.eventNotification.upsert({
            where: { idempotencyKey: `ticket-${t.id}-invitation` },
            create: {
              eventId,
              ticketId: t.id,
              recipientEmail: t.email,
              type: EventNotificationType.INVITATION,
              status: EventNotificationStatus.PENDING,
              idempotencyKey: `ticket-${t.id}-invitation`,
            },
            update: {
              recipientEmail: t.email,
            },
          }),
        ),
      );

      if (shouldSendEmail) {
        const notifMap = new Map(notifs.map((n) => [n.ticketId, n.id]));
        const jobs = result.createdTickets.map((t) => {
          const dispatchToken = randomUUID();
          const jobId = `bulk-invite-${eventId}-${t.id}`;
          return {
            name: "send-invitation-email",
            data: {
              eventId,
              ticketId: t.id,
              notificationId: notifMap.get(t.id),
              email: t.email,
              fullName: t.fullName,
              studentId: t.studentId,
              ticketCode: t.ticketCode,
              seatNumber: t.seatNumber,
              gender: t.gender,
              customSubject: audience.customSubject,
              customHtml: audience.customHtml,
              dispatchToken,
            },
            opts: {
              jobId,
              attempts: 3,
              backoff: { type: "exponential", delay: 3000 },
              removeOnComplete: true,
            },
          };
        });

        try {
          const claims = await Promise.all(
            jobs.map((job) =>
              this.prisma.eventNotification.updateMany({
                where: {
                  id: job.data.notificationId,
                  status: EventNotificationStatus.PENDING,
                  deliveryClaimToken: null,
                },
                data: {
                  status: EventNotificationStatus.DISPATCHED,
                  dispatchToken: job.data.dispatchToken,
                  dispatchedAt: new Date(),
                  jobId: job.opts.jobId,
                  lastError: null,
                },
              }),
            ),
          );
          if (claims.some((claim) => claim.count !== 1)) {
            throw new Error("At least one bulk invitation notification could not be claimed for dispatch.");
          }
          await this.emailQueue.addBulk(jobs);
        } catch (queueErr: any) {
          this.logger.error(`Failed to bulk queue invitation emails: ${queueErr.message}`);
          await Promise.all(jobs.map((job) => this.prisma.eventNotification.updateMany({
            where: {
              id: job.data.notificationId,
              dispatchToken: job.data.dispatchToken,
              status: EventNotificationStatus.DISPATCHED,
              deliveryClaimToken: null,
            },
            data: { status: EventNotificationStatus.FAILED, lastError: `Queue dispatch error: ${queueErr.message}` },
          })));
        }
      } else {
        await this.prisma.eventNotification.updateMany({
          where: { id: { in: notifs.map((n) => n.id) } },
          data: {
            status: EventNotificationStatus.FAILED,
            lastError: "Email delivery disabled for event (sendInvitationEmail is false)",
          },
        });
      }
    }

    await this.audit.logAction({
      actorId: userId,
      actor: "Staff",
      action: "event.invitation.bulk_dispatch",
      target: `Event:${eventId}`,
      metadata: JSON.stringify({
        dispatchedCount: result.dispatchedCount,
        totalSelected: resolved.totalRecipients,
        missingStudentIdCount: result.missingStudentIdCount,
        capacityExceededCount: result.capacityExceededCount,
      }),
    });

    return {
      dispatchedCount: result.dispatchedCount,
      skippedCount: result.skippedCount,
      duplicateEmailCount: result.duplicateEmailCount,
      missingStudentIdCount: result.missingStudentIdCount,
      audienceModeSkippedCount: result.audienceModeSkippedCount,
      capacityExceededCount: result.capacityExceededCount,
      message: `Successfully created ${result.dispatchedCount} tickets${shouldSendEmail ? " and queued invitation emails" : ""}.${
        result.skippedCount > 0 ? ` (${result.skippedCount} skipped)` : ""
      }`,
    };
  }

  // ==========================================
  // 6. EVENT CHECK-IN (SCANNER & MANUAL)
  // ==========================================

  async checkIn(eventId: string, rawIdentifier: string, staffId: string) {
    const identifier = rawIdentifier.trim();
    if (!identifier) {
      throw new BadRequestException("Identifier cannot be empty.");
    }

    const checkedInTicket = await this.prisma.$transaction(async (tx) => {
      // 1. Lock the Event row to serialize concurrent check-ins and finalizations
      const lockedEvent = await tx.$queryRawUnsafe<Array<{
        id: string;
        status: string;
        title: string;
        seatingMode: EventSeatingMode;
        venueSnapshot: unknown;
        seatAssignmentTiming: EventSeatAssignmentTiming;
      }>>(
        "SELECT id, status, title, seatingMode, venueSnapshot, seatAssignmentTiming FROM `Event` WHERE id = ? FOR UPDATE",
        eventId,
      );
      const ev = lockedEvent[0];
      if (!ev) throw new NotFoundException(`Event not found: ${eventId}`);

      if (ev.status === EventStatus.Ended) {
        throw new BadRequestException("Event has already ended. Check-ins are closed.");
      }
      if (ev.status === EventStatus.Cancelled) {
        throw new BadRequestException("Event has been cancelled. Check-ins are rejected.");
      }
      if (ev.status === EventStatus.Draft) {
        throw new BadRequestException("Event is currently in draft. Check-ins are not active.");
      }
      if (ev.status !== EventStatus.Published) {
        throw new BadRequestException(`Event is not active for check-ins (current status: ${ev.status}).`);
      }

      // 2. Find ticket by ticketCode OR by studentId for this specific event
      const ticket = await tx.eventTicket.findFirst({
        where: {
          eventId,
          OR: [{ ticketCode: identifier }, { studentId: identifier }],
        },
      });

      if (!ticket) {
        // Check if there is an unapproved/rejected submission for context
        const sub = await tx.eventSubmission.findFirst({
          where: { eventId, studentId: identifier },
        });
        if (sub) {
          if (sub.status === EventSubmissionStatus.Pending) {
            throw new BadRequestException(`Registration for "${sub.fullName}" is still pending approval.`);
          }
          if (sub.status === EventSubmissionStatus.Rejected) {
            throw new BadRequestException(`Registration for "${sub.fullName}" was rejected.`);
          }
        }
        throw new NotFoundException(`Identifier "${identifier}" is not registered or invited for this event.`);
      }

      if (ticket.status === EventTicketStatus.Revoked) {
        throw new BadRequestException(`Ticket for "${ticket.fullName}" has been revoked.`);
      }
      if (ticket.status === EventTicketStatus.Cancelled) {
        throw new BadRequestException(`Ticket for "${ticket.fullName}" was cancelled.`);
      }

      if (ticket.isCheckedIn) {
        const timeStr = ticket.checkedInAt
          ? ticket.checkedInAt.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", timeZone: "Africa/Cairo" })
          : "earlier";
        throw new BadRequestException(
          `"${ticket.fullName}" is already checked in (arrival: ${timeStr}).`,
        );
      }

      // 3. Allocate seat dynamically if event requires seating and seat has not been assigned yet
      let assignedSeatNumber = ticket.seatNumber;
      let seatJustAssigned = false;
      if (!assignedSeatNumber && ev.seatingMode !== EventSeatingMode.NONE && ev.venueSnapshot) {
        const snapshot = parseJsonField(ev.venueSnapshot);
        if (snapshot?.hasSeatLayout !== false && snapshot?.layoutData) {
          const alloc = await this.seatAllocation.allocateSeatInTx(tx, eventId, ticket.id, ticket.gender);
          if (alloc) {
            assignedSeatNumber = alloc.seatNumber;
            seatJustAssigned = true;
          }
        }
      }

      // 4. Atomically update the ticket only if it remains Active and isCheckedIn === false
      const now = new Date();
      const updateResult = await tx.eventTicket.updateMany({
        where: {
          id: ticket.id,
          status: EventTicketStatus.Active,
          isCheckedIn: false,
        },
        data: {
          isCheckedIn: true,
          checkedInAt: now,
          checkedInById: staffId,
          ...(assignedSeatNumber ? { seatNumber: assignedSeatNumber } : {}),
        },
      });

      if (updateResult.count === 0) {
        // Lost race condition to another concurrent check-in
        const fresh = await tx.eventTicket.findUnique({ where: { id: ticket.id } });
        const timeStr = fresh?.checkedInAt
          ? fresh.checkedInAt.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", timeZone: "Africa/Cairo" })
          : "earlier";
        throw new BadRequestException(
          `"${ticket.fullName}" is already checked in (arrival: ${timeStr}).`,
        );
      }

      let notificationId: string | null = null;
      let dispatchToken: string | null = null;
      if (seatJustAssigned && assignedSeatNumber) {
        dispatchToken = randomUUID();
        const notif = await tx.eventNotification.create({
          data: {
            eventId,
            ticketId: ticket.id,
            submissionId: ticket.submissionId || null,
            recipientEmail: ticket.email,
            type: EventNotificationType.SEAT_ASSIGNED,
            status: EventNotificationStatus.PENDING,
            dispatchToken,
            idempotencyKey: `seat-assigned-${ticket.id}-${Date.now()}`,
          },
        });
        notificationId = notif.id;
      }

      return {
        ticketId: ticket.id,
        submissionId: ticket.submissionId,
        fullName: ticket.fullName,
        email: ticket.email,
        ticketCode: ticket.ticketCode,
        studentId: ticket.studentId,
        attendeeType: ticket.attendeeType,
        seatNumber: assignedSeatNumber,
        seatJustAssigned,
        notificationId,
        dispatchToken,
        affiliation: ticket.affiliation,
        checkedInAt: now.toISOString(),
        eventName: ev.title,
      };
    });

    if (checkedInTicket.seatJustAssigned && checkedInTicket.notificationId && this.emailQueue?.add) {
      try {
        const jobId = `seat-assigned-${checkedInTicket.ticketId}-${Date.now()}`;
        const claim = await this.prisma.eventNotification.updateMany({
          where: {
            id: checkedInTicket.notificationId,
            status: EventNotificationStatus.PENDING,
          },
          data: {
            status: EventNotificationStatus.DISPATCHED,
            dispatchedAt: new Date(),
            jobId,
          },
        });
        if (claim.count === 1) {
          await this.emailQueue.add(
            "send-seat-assigned-email",
            {
              eventId,
              ticketId: checkedInTicket.ticketId,
              submissionId: checkedInTicket.submissionId || undefined,
              notificationId: checkedInTicket.notificationId,
              email: checkedInTicket.email,
              fullName: checkedInTicket.fullName,
              studentId: checkedInTicket.studentId,
              ticketCode: checkedInTicket.ticketCode,
              seatNumber: checkedInTicket.seatNumber,
              dispatchToken: checkedInTicket.dispatchToken,
            },
            { jobId, attempts: 3, backoff: { type: "exponential", delay: 3000 }, removeOnComplete: true },
          );
        }
      } catch (queueErr: any) {
        this.logger.error(`Failed to queue seat assigned email for ticket ${checkedInTicket.ticketId}: ${queueErr.message}`);
      }
    }

    await this.audit.logAction({
      actorId: staffId,
      actor: "Staff",
      action: "event.checkin",
      target: `EventTicket:${checkedInTicket.ticketId}`,
      metadata: JSON.stringify({
        eventId,
        ticketCode: checkedInTicket.ticketCode,
        fullName: checkedInTicket.fullName,
        seatNumber: checkedInTicket.seatNumber,
      }),
    });

    return {
      success: true,
      ticketId: checkedInTicket.ticketId,
      fullName: checkedInTicket.fullName,
      email: checkedInTicket.email,
      ticketCode: checkedInTicket.ticketCode,
      identifier: checkedInTicket.ticketCode,
      studentId: checkedInTicket.studentId,
      attendeeType: checkedInTicket.attendeeType,
      seatNumber: checkedInTicket.seatNumber,
      affiliation: checkedInTicket.affiliation,
      checkedInAt: checkedInTicket.checkedInAt,
      eventName: checkedInTicket.eventName,
    };
  }

  async getCheckInStats(eventId: string) {
    const event = await this.prisma.event.findUnique({ where: { id: eventId } });
    if (!event) throw new NotFoundException(`Event not found: ${eventId}`);

    const [totalEligible, checkedIn, recentCheckIns] = await Promise.all([
      this.prisma.eventTicket.count({
        where: { eventId, status: EventTicketStatus.Active },
      }),
      this.prisma.eventTicket.count({
        where: { eventId, status: EventTicketStatus.Active, isCheckedIn: true },
      }),
      this.prisma.eventTicket.findMany({
        where: { eventId, isCheckedIn: true },
        take: 10,
        orderBy: { checkedInAt: "desc" },
        include: { checkedInBy: { select: { name: true } } },
      }),
    ]);

    const remaining = Math.max(0, totalEligible - checkedIn);
    const attendancePercentage =
      totalEligible > 0 ? Math.round((checkedIn / totalEligible) * 1000) / 10 : 0;

    return {
      eventId: event.id,
      eventTitle: event.title,
      eventStatus: event.status,
      totalEligible,
      checkedIn,
      remaining,
      attendancePercentage,
      recentCheckIns: recentCheckIns.map((t) => ({
        id: t.id,
        fullName: t.fullName,
        identifier: t.ticketCode,
        studentId: t.studentId,
        attendeeType: t.attendeeType,
        seatNumber: t.seatNumber,
        affiliation: t.affiliation,
        checkedInAt: t.checkedInAt?.toISOString(),
        checkedInBy: t.checkedInBy?.name || "Staff",
      })),
    };
  }

  async getEventSeatingMap(eventId: string) {
    const event = await this.prisma.event.findUnique({
      where: { id: eventId },
      include: {
        venueTemplate: true,
      },
    });
    if (!event) throw new NotFoundException(`Event not found: ${eventId}`);

    const reservations = await this.prisma.eventSeatReservation.findMany({
      where: { eventId },
      include: {
        ticket: {
          select: {
            id: true,
            fullName: true,
            ticketCode: true,
            studentId: true,
            gender: true,
            affiliation: true,
            isCheckedIn: true,
          },
        },
      },
      orderBy: [{ partitionId: "asc" }, { rowNumber: "asc" }, { seatIndex: "asc" }],
    });

    const parseJsonField = (val: any) => {
      if (!val) return null;
      if (typeof val === "string") {
        try {
          return JSON.parse(val);
        } catch {
          return val;
        }
      }
      return val;
    };

    return {
      eventId: event.id,
      title: event.title,
      seatingMode: event.seatingMode,
      seatOrderingMode: event.seatOrderingMode,
      genderSeatingConfig: parseJsonField(event.genderSeatingConfig),
      venueTemplate: event.venueTemplate,
      venueSnapshot: (() => {
        const snapshot = parseJsonField(event.venueSnapshot);
        if (!snapshot) return null;
        if (snapshot.layoutData) return snapshot;
        const layout = snapshot as VenueLayoutData;
        return {
          templateId: event.venueTemplateId,
          name: event.venueTemplate?.name || event.location,
          description: event.venueTemplate?.description || null,
          partitionCount: layout.partitionCount,
          totalCapacity: generateVenueSeats(layout).length,
          layoutData: layout,
        };
      })(),
      reservations: reservations.map((r) => ({
        id: r.id,
        seatNumber: r.seatNumber,
        partitionId: r.partitionId,
        rowNumber: r.rowNumber,
        seatIndex: r.seatIndex,
        assignedGender: r.gender,
        attendeeName: r.ticket.fullName,
        ticketCode: r.ticket.ticketCode,
        studentId: r.ticket.studentId,
        gender: r.ticket.gender,
        affiliation: r.ticket.affiliation,
        isCheckedIn: r.ticket.isCheckedIn,
      })),
    };
  }

  async getMyTickets(userId: string) {
    if (!userId) throw new ForbiddenException("Sign in to view your event tickets.");
    const tickets = await this.prisma.eventTicket.findMany({
      where: { userId, status: EventTicketStatus.Active },
      include: {
        event: {
          select: {
            id: true,
            title: true,
            description: true,
            location: true,
            startDate: true,
            endDate: true,
            status: true,
            venueSnapshot: true,
          },
        },
      },
      orderBy: [{ event: { startDate: "asc" } }, { createdAt: "desc" }],
    });

    return tickets.map((ticket) => ({
      id: ticket.id,
      eventId: ticket.eventId,
      ticketCode: ticket.ticketCode,
      studentId: ticket.studentId,
      fullName: ticket.fullName,
      status: ticket.status,
      seatNumber: ticket.seatNumber,
      affiliation: ticket.affiliation,
      gender: ticket.gender,
      isCheckedIn: ticket.isCheckedIn,
      checkedInAt: ticket.checkedInAt?.toISOString() || null,
      event: {
        id: ticket.event.id,
        title: ticket.event.title,
        description: ticket.event.description,
        location: ticket.event.location,
        startDate: ticket.event.startDate.toISOString(),
        endDate: ticket.event.endDate?.toISOString() || null,
        status: ticket.event.status,
        venueName: (ticket.event.venueSnapshot as any)?.name || ticket.event.location,
        venueDescription: (ticket.event.venueSnapshot as any)?.description || null,
      },
      seatMap: ticket.seatNumber ? buildSeatMapData(ticket.event.venueSnapshot, ticket.seatNumber) : null,
    }));
  }

  // ==========================================
  // 7. ATTENDANCE REPORTING
  // ==========================================

  async getAttendanceReport(
    eventId: string,
    query: {
      search?: string;
      status?: EventTicketStatus;
      isCheckedIn?: string;
      source?: EventTicketSource;
      page?: number;
      limit?: number;
    },
  ) {
    const event = await this.prisma.event.findUnique({ where: { id: eventId } });
    if (!event) throw new NotFoundException(`Event not found: ${eventId}`);

    const page = Math.max(1, Number(query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(query.limit) || 25));
    const skip = (page - 1) * limit;

    const where: Prisma.EventTicketWhereInput = { eventId };
    if (query.status) where.status = query.status;
    if (query.source) where.source = query.source;
    if (query.isCheckedIn !== undefined) {
      where.isCheckedIn = query.isCheckedIn === "true";
    }
    if (query.search) {
      const s = query.search.trim();
      where.OR = [
        { fullName: { contains: s } },
        { email: { contains: s } },
        { ticketCode: { contains: s } },
        { studentId: { contains: s } },
      ];
    }

    const [total, tickets, stats] = await Promise.all([
      this.prisma.eventTicket.count({ where }),
      this.prisma.eventTicket.findMany({
        where,
        skip,
        take: limit,
        orderBy: [{ isCheckedIn: "desc" }, { createdAt: "desc" }],
        include: { checkedInBy: { select: { name: true } } },
      }),
      this.getCheckInStats(eventId),
    ]);

    return {
      stats,
      data: tickets.map((t) => ({
        id: t.id,
        fullName: t.fullName,
        email: t.email,
        studentId: t.studentId,
        ticketCode: t.ticketCode,
        attendeeType: t.attendeeType,
        source: t.source,
        affiliation: t.affiliation,
        institution: t.institution || (t.affiliation === "OTHER" ? "External Institution" : "Obour University for Science and Technology"),
        seatNumber: t.seatNumber || null,
        status: t.status,
        isCheckedIn: t.isCheckedIn,
        checkedInAt: t.checkedInAt?.toISOString() || null,
        checkedInBy: t.checkedInBy?.name || null,
        invitationSentAt: t.invitationSentAt?.toISOString() || null,
        invitationError: t.invitationError || null,
        createdAt: t.createdAt.toISOString(),
      })),
      meta: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  async exportAttendanceCsv(eventId: string) {
    const event = await this.prisma.event.findUnique({ where: { id: eventId } });
    if (!event) throw new NotFoundException(`Event not found: ${eventId}`);

    const tickets = await this.prisma.eventTicket.findMany({
      where: { eventId },
      orderBy: [{ isCheckedIn: "desc" }, { fullName: "asc" }],
      include: { checkedInBy: { select: { name: true } } },
    });

    const headers = [
      "Full Name",
      "Identifier",
      "Student ID",
      "Custom Code",
      "Attendee Type",
      "Email",
      "Source",
      "Status",
      "Checked In",
      "Arrival Time",
      "Staff Operator",
      "Email Delivered At",
      "Delivery Error",
    ];

    const rows = tickets.map((t) => [
      `"${t.fullName.replace(/"/g, '""')}"`,
      `"${t.ticketCode.replace(/"/g, '""')}"`,
      `"${(t.studentId || "").replace(/"/g, '""')}"`,
      `"${((t as any).customCode || "").replace(/"/g, '""')}"`,
      t.attendeeType,
      `"${t.email.replace(/"/g, '""')}"`,
      t.source,
      t.status,
      t.isCheckedIn ? "Yes" : "No",
      t.checkedInAt ? `"${t.checkedInAt.toISOString()}"` : '""',
      `"${(t.checkedInBy?.name || "").replace(/"/g, '""')}"`,
      t.invitationSentAt ? `"${t.invitationSentAt.toISOString()}"` : '""',
      `"${(t.invitationError || "").replace(/"/g, '""')}"`,
    ]);

    return [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");
  }

  // ==========================================
  // 8. EVENT EMAIL SETTINGS & DESIGNER
  // ==========================================

  async getEmailSettings(eventId: string) {
    const settings = await this.prisma.eventEmailSettings.findUnique({
      where: { eventId },
    });
    if (!settings) throw new NotFoundException(`Email settings not found for event: ${eventId}`);
    return settings;
  }

  async updateEmailSettings(eventId: string, dto: UpdateEventEmailSettingsDto, userId: string) {
    const existing = await this.prisma.eventEmailSettings.findUnique({ where: { eventId } });
    if (!existing) throw new NotFoundException(`Email settings not found for event: ${eventId}`);

    const updated = await this.prisma.eventEmailSettings.update({
      where: { eventId },
      data: {
        sendAcceptanceEmail: dto.sendAcceptanceEmail,
        sendRejectionEmail: dto.sendRejectionEmail,
        includeQrInAcceptanceEmail: dto.includeQrInAcceptanceEmail,
        sendInvitationEmail: dto.sendInvitationEmail,
        acceptanceSubject: dto.acceptanceSubject,
        acceptanceHtml: dto.acceptanceHtml,
        acceptanceText: dto.acceptanceText,
        rejectionSubject: dto.rejectionSubject,
        rejectionHtml: dto.rejectionHtml,
        rejectionText: dto.rejectionText,
        invitationSubject: dto.invitationSubject,
        invitationHtml: dto.invitationHtml,
        invitationText: dto.invitationText,
        accentColor: dto.accentColor,
        bannerUrl: dto.bannerUrl,
      },
    });

    await this.audit.logAction({
      actorId: userId,
      actor: "Staff",
      action: "event.email_settings.update",
      target: `EventEmailSettings:${eventId}`,
    });

    return updated;
  }

  async previewEmail(eventId: string, dto: PreviewEventEmailDto) {
    const event = await this.prisma.event.findUnique({ where: { id: eventId } });
    if (!event) throw new NotFoundException(`Event not found: ${eventId}`);

    const settings = await this.getEmailSettings(eventId);

    const type = dto.type || "acceptance";
    let rawHtml = dto.html || "";
    let rawSubject = dto.subject || "";

    if (!rawHtml) {
      if (type === "acceptance") rawHtml = settings.acceptanceHtml || "";
      else if (type === "rejection") rawHtml = settings.rejectionHtml || "";
      else rawHtml = settings.invitationHtml || "";
    }
    if (!rawSubject) {
      if (type === "acceptance") rawSubject = settings.acceptanceSubject || "";
      else if (type === "rejection") rawSubject = settings.rejectionSubject || "";
      else rawSubject = settings.invitationSubject || "";
    }

    const sampleQr = await this.qr.generateDataUrl("2026001");
    const sampleQrImg = `<img src="${sampleQr}" alt="Ticket QR Code" style="width: 200px; height: 200px; margin: 0 auto; display: block; border: 1px solid #e2e8f0; border-radius: 8px;" />`;
    const sampleLayout = getLayoutFromSnapshot(event.venueSnapshot);
    const sampleSeatNumber = sampleLayout ? generateVenueSeats(sampleLayout)[0]?.seatNumber || "" : "";
    const sampleSeatMap = renderSeatMapHtml(event.venueSnapshot, sampleSeatNumber);

    const substitutions: Record<string, string> = {
      "{{recipient_name}}": "Ahmed Ibrahim",
      "{{student_id}}": "2026001",
      "{{event_title}}": event.title,
      "{{event_description}}": event.description || "Official community event",
      "{{event_location}}": event.location,
      "{{event_date}}": new Date(event.startDate).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: (event as any)?.timeZone || "Africa/Cairo" }),
      "{{event_time}}": new Date(event.startDate).toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", timeZone: (event as any)?.timeZone || "Africa/Cairo" }),
      "{{ticket_qr}}": sampleQrImg,
      "{{seat_number}}": sampleSeatNumber,
      "{{seatNumber}}": sampleSeatNumber,
      "{{seat_map}}": sampleSeatMap,
      "{{seatMap}}": sampleSeatMap,
      "{{ticket_code}}": "2026001",
      "{{submission_status}}": type === "acceptance" ? "Accepted" : type === "rejection" ? "Rejected" : "Invited",
    };

    const rawHtmlWithMap = sampleSeatMap && !/\{\{\s*seat_?map\s*\}\}|\{\{\s*seatMap\s*\}\}/i.test(rawHtml)
      ? `${rawHtml}${sampleSeatMap}`
      : rawHtml;
    let renderedHtml = rawHtmlWithMap;
    let renderedSubject = rawSubject;
    for (const [k, v] of Object.entries(substitutions)) {
      renderedHtml = renderedHtml.split(k).join(v);
      renderedSubject = renderedSubject.split(k).join(v);
    }

    return {
      subject: renderedSubject,
      html: sanitizeHtml(wrapEventEmailHtml(renderedHtml, event, settings)),
    };
  }

  async retryTicketEmail(eventId: string, ticketId: string, userId: string) {
    const event = await this.prisma.event.findUnique({ where: { id: eventId } });
    if (!event) throw new NotFoundException(`Event not found: ${eventId}`);
    if (event.status === EventStatus.Cancelled) {
      throw new BadRequestException("Cannot retry email for a cancelled event.");
    }
    if (event.status === EventStatus.Draft) {
      throw new BadRequestException("Cannot retry notification for an unpublished draft event.");
    }

    const ticket = await this.prisma.eventTicket.findUnique({
      where: { id: ticketId },
      include: { submission: true },
    });
    if (!ticket || ticket.eventId !== eventId) {
      throw new NotFoundException(`Ticket not found: ${ticketId}`);
    }
    if (ticket.status !== EventTicketStatus.Active) {
      throw new BadRequestException(`Cannot send email for ticket with status ${ticket.status}.`);
    }

    const isAcceptance = ticket.source === EventTicketSource.FORM_SUBMISSION && !!ticket.submissionId;

    // New invitations cannot be dispatched or retried if event is not Published
    if (!isAcceptance && event.status !== EventStatus.Published) {
      throw new BadRequestException(
        `Cannot dispatch or retry invitations for an event with status ${event.status}. New invitations require a Published event.`,
      );
    }
    // Outcome notification retry for an event that is neither Published nor Ended is invalid
    if (isAcceptance && event.status !== EventStatus.Published && event.status !== EventStatus.Ended) {
      throw new BadRequestException(`Cannot retry notification for an event with status ${event.status}.`);
    }

    const idempotencyKey = isAcceptance
      ? `submission-${ticket.submissionId}-acceptance`
      : `ticket-${ticket.id}-invitation`;

    let notification = await this.prisma.eventNotification.findUnique({
      where: { idempotencyKey },
    });

    if (notification) {
      if (notification.status === EventNotificationStatus.SENT) {
        throw new BadRequestException("Notification for this ticket has already been sent successfully and cannot be retried.");
      }
      if (notification.status === EventNotificationStatus.DISPATCHED) {
        throw new ConflictException("Notification is currently being dispatched. Please wait for the current attempt to finish.");
      }
    } else {
      notification = await this.prisma.eventNotification.create({
        data: {
          eventId,
          ticketId: ticket.id,
          submissionId: ticket.submissionId,
          recipientEmail: ticket.email,
          type: isAcceptance ? EventNotificationType.ACCEPTANCE : EventNotificationType.INVITATION,
          status: EventNotificationStatus.PENDING,
          idempotencyKey,
        },
      });
    }

    // Atomic CAS claim: only claim if in PENDING or FAILED and deliveryClaimToken is null
    const dispatchToken = randomUUID();
    const jobId = isAcceptance
      ? `retry-accept-${ticket.id}-${Date.now()}`
      : `retry-invite-${ticket.id}-${Date.now()}`;

    const claim = await this.prisma.eventNotification.updateMany({
      where: {
        id: notification.id,
        status: { in: [EventNotificationStatus.PENDING, EventNotificationStatus.FAILED] },
        deliveryClaimToken: null,
      },
      data: {
        status: EventNotificationStatus.DISPATCHED,
        dispatchToken,
        dispatchedAt: new Date(),
        jobId,
        lastError: null,
      },
    });

    if (claim.count === 0) {
      const fresh = await this.prisma.eventNotification.findUnique({ where: { id: notification.id } });
      if (fresh?.status === EventNotificationStatus.SENT) {
        throw new BadRequestException("Notification for this ticket has already been sent successfully and cannot be retried.");
      }
      if (fresh?.status === EventNotificationStatus.DISPATCHED || fresh?.deliveryClaimToken !== null) {
        throw new ConflictException("Notification is currently being dispatched. Please wait for the current attempt to finish.");
      }
      throw new BadRequestException("Notification is not in a retryable state.");
    }

    let job;
    try {
      if (isAcceptance) {
        job = await this.emailQueue.add(
          "send-acceptance-email",
          {
            eventId,
            submissionId: ticket.submissionId!,
            ticketId: ticket.id,
            notificationId: notification.id,
            email: ticket.email,
            fullName: ticket.fullName,
            studentId: ticket.studentId,
            dispatchToken,
          },
          {
            jobId,
            attempts: 3,
            backoff: { type: "exponential", delay: 3000 },
            removeOnComplete: true,
          },
        );
      } else {
        job = await this.emailQueue.add(
          "send-invitation-email",
          {
            eventId,
            ticketId: ticket.id,
            notificationId: notification.id,
            email: ticket.email,
            fullName: ticket.fullName,
            studentId: ticket.studentId,
            ticketCode: ticket.ticketCode,
            dispatchToken,
          },
          {
            jobId,
            attempts: 3,
            backoff: { type: "exponential", delay: 3000 },
            removeOnComplete: true,
          },
        );
      }

      // Reset error state on ticket
      await this.prisma.eventTicket.update({
        where: { id: ticket.id },
        data: { invitationError: null },
      });
    } catch (queueErr: any) {
      this.logger.error(`Failed to queue email for ticket ${ticket.id}: ${queueErr.message}`);
      await this.prisma.eventNotification.updateMany({
        where: { id: notification.id, dispatchToken, status: EventNotificationStatus.DISPATCHED },
        data: {
          status: EventNotificationStatus.FAILED,
          lastError: `Queue dispatch error: ${queueErr.message}`,
        },
      });
      await this.prisma.eventTicket.update({
        where: { id: ticket.id },
        data: { invitationError: `Queue dispatch error: ${queueErr.message}` },
      });
      throw queueErr;
    }

    await this.audit.logAction({
      actorId: userId,
      actor: "Staff",
      action: "event.ticket.retry_email",
      target: `EventTicket:${ticket.id}`,
      metadata: JSON.stringify({
        eventId,
        ticketCode: ticket.ticketCode,
        email: ticket.email,
        source: ticket.source,
      }),
    });

    return {
      success: true,
      message: isAcceptance
        ? "Ticket acceptance email has been queued for redelivery."
        : "Ticket invitation email has been queued for redelivery.",
      jobId: job.id,
    };
  }

  async retrySubmissionEmail(eventId: string, submissionId: string, userId: string) {
    const event = await this.prisma.event.findUnique({ where: { id: eventId } });
    if (!event) throw new NotFoundException(`Event not found: ${eventId}`);
    if (event.status === EventStatus.Cancelled) {
      throw new BadRequestException("Cannot retry email for a cancelled event.");
    }
    if (event.status === EventStatus.Draft) {
      throw new BadRequestException("Cannot retry email for an unpublished draft event.");
    }

    const sub = await this.prisma.eventSubmission.findUnique({
      where: { id: submissionId },
      include: { ticket: true },
    });
    if (!sub || sub.eventId !== eventId) {
      throw new NotFoundException(`Submission not found: ${submissionId}`);
    }

    if (sub.status === EventSubmissionStatus.Pending) {
      throw new BadRequestException("Cannot retry email for a pending submission. Review the submission first.");
    }

    if (sub.status === EventSubmissionStatus.Accepted) {
      if (!sub.ticket) {
        throw new BadRequestException("Accepted submission has no associated ticket.");
      }
      return this.retryTicketEmail(eventId, sub.ticket.id, userId);
    }

    // For rejection: event must be Published or Ended
    if (event.status !== EventStatus.Published && event.status !== EventStatus.Ended) {
      throw new BadRequestException(`Cannot retry rejection email for an event with status ${event.status}.`);
    }

    const idempotencyKey = `submission-${sub.id}-rejection`;
    let notification = await this.prisma.eventNotification.findUnique({
      where: { idempotencyKey },
    });

    if (notification) {
      if (notification.status === EventNotificationStatus.SENT) {
        throw new BadRequestException("Rejection notification has already been sent successfully and cannot be retried.");
      }
      if (notification.status === EventNotificationStatus.DISPATCHED) {
        throw new ConflictException("Notification is currently being dispatched. Please wait for the current attempt to finish.");
      }
    } else {
      notification = await this.prisma.eventNotification.create({
        data: {
          eventId,
          submissionId: sub.id,
          recipientEmail: sub.email,
          type: EventNotificationType.REJECTION,
          status: EventNotificationStatus.PENDING,
          idempotencyKey,
        },
      });
    }

    // Atomic CAS claim: only claim if in PENDING or FAILED and deliveryClaimToken is null
    const dispatchToken = randomUUID();
    const jobId = `retry-reject-${sub.id}-${Date.now()}`;
    const claim = await this.prisma.eventNotification.updateMany({
      where: {
        id: notification.id,
        status: { in: [EventNotificationStatus.PENDING, EventNotificationStatus.FAILED] },
        deliveryClaimToken: null,
      },
      data: {
        status: EventNotificationStatus.DISPATCHED,
        dispatchToken,
        dispatchedAt: new Date(),
        jobId,
        lastError: null,
      },
    });

    if (claim.count === 0) {
      const fresh = await this.prisma.eventNotification.findUnique({ where: { id: notification.id } });
      if (fresh?.status === EventNotificationStatus.SENT) {
        throw new BadRequestException("Rejection notification has already been sent successfully and cannot be retried.");
      }
      if (fresh?.status === EventNotificationStatus.DISPATCHED || fresh?.deliveryClaimToken !== null) {
        throw new ConflictException("Notification is currently being dispatched. Please wait for the current attempt to finish.");
      }
      throw new BadRequestException("Notification is not in a retryable state.");
    }

    let job;
    try {
      job = await this.emailQueue.add(
        "send-rejection-email",
        {
          eventId,
          submissionId: sub.id,
          notificationId: notification.id,
          email: sub.email,
          fullName: sub.fullName,
          studentId: sub.studentId,
          dispatchToken,
        },
        {
          jobId,
          attempts: 3,
          backoff: { type: "exponential", delay: 3000 },
          removeOnComplete: true,
        },
      );
    } catch (queueErr: any) {
      this.logger.error(`Failed to queue rejection email for submission ${sub.id}: ${queueErr.message}`);
      await this.prisma.eventNotification.updateMany({
        where: { id: notification.id, dispatchToken, status: EventNotificationStatus.DISPATCHED },
        data: {
          status: EventNotificationStatus.FAILED,
          lastError: `Queue dispatch error: ${queueErr.message}`,
        },
      });
      throw queueErr;
    }

    await this.audit.logAction({
      actorId: userId,
      actor: "Staff",
      action: "event.submission.retry_email",
      target: `EventSubmission:${sub.id}`,
      metadata: JSON.stringify({ eventId, email: sub.email, status: sub.status }),
    });

    return {
      success: true,
      message: "Submission rejection email has been queued for redelivery.",
      jobId: job.id,
    };
  }

  async retryNotification(eventId: string, notificationId: string, userId: string) {
    const event = await this.prisma.event.findUnique({ where: { id: eventId } });
    if (!event) throw new NotFoundException(`Event not found: ${eventId}`);
    if (event.status === EventStatus.Cancelled) {
      throw new BadRequestException("Cannot retry notification for a cancelled event.");
    }
    if (event.status === EventStatus.Draft) {
      throw new BadRequestException("Cannot retry notification for an unpublished draft event.");
    }

    const notification = await this.prisma.eventNotification.findUnique({
      where: { id: notificationId },
      include: { ticket: true, submission: true },
    });

    if (!notification || notification.eventId !== eventId) {
      throw new NotFoundException(`Notification not found: ${notificationId}`);
    }

    if (notification.status === EventNotificationStatus.SENT) {
      throw new BadRequestException("Notification has already been sent successfully and cannot be retried.");
    }
    if (notification.status === EventNotificationStatus.DISPATCHED) {
      throw new ConflictException("Notification is currently being dispatched. Please wait for the current attempt to finish.");
    }
    if (notification.status !== EventNotificationStatus.PENDING && notification.status !== EventNotificationStatus.FAILED) {
      throw new BadRequestException(`Notification with status ${notification.status} cannot be retried.`);
    }

    if (notification.type === EventNotificationType.INVITATION) {
      if (event.status !== EventStatus.Published) {
        throw new BadRequestException("Cannot dispatch or retry invitations for an event that is not Published.");
      }
      if (!notification.ticket || notification.ticket.status !== EventTicketStatus.Active) {
        throw new BadRequestException("Associated ticket is not active.");
      }
    } else if (notification.type === EventNotificationType.ACCEPTANCE) {
      if (event.status !== EventStatus.Published && event.status !== EventStatus.Ended) {
        throw new BadRequestException(`Cannot retry acceptance notification for an event with status ${event.status}.`);
      }
      if (!notification.submission || notification.submission.status !== EventSubmissionStatus.Accepted) {
        throw new BadRequestException("Associated submission is not accepted.");
      }
    } else if (notification.type === EventNotificationType.SEAT_ASSIGNED) {
      if (event.status !== EventStatus.Published && event.status !== EventStatus.Ended) {
        throw new BadRequestException(`Cannot retry seat assignment notification for an event with status ${event.status}.`);
      }
      if (!notification.ticket || notification.ticket.status !== EventTicketStatus.Active) {
        throw new BadRequestException("Associated ticket is not active.");
      }
    } else {
      if (event.status !== EventStatus.Published && event.status !== EventStatus.Ended) {
        throw new BadRequestException(`Cannot retry rejection notification for an event with status ${event.status}.`);
      }
      if (!notification.submission || notification.submission.status !== EventSubmissionStatus.Rejected) {
        throw new BadRequestException("Associated submission is not rejected.");
      }
    }

    // Atomic CAS claim: only claim if still in PENDING or FAILED and deliveryClaimToken is null
    const dispatchToken = randomUUID();
    const jobId = `retry-${notification.type.toLowerCase()}-${notification.id}-${Date.now()}`;
    const claim = await this.prisma.eventNotification.updateMany({
      where: {
        id: notification.id,
        status: { in: [EventNotificationStatus.PENDING, EventNotificationStatus.FAILED] },
        deliveryClaimToken: null,
      },
      data: {
        status: EventNotificationStatus.DISPATCHED,
        dispatchToken,
        dispatchedAt: new Date(),
        jobId,
        lastError: null,
      },
    });

    if (claim.count === 0) {
      const fresh = await this.prisma.eventNotification.findUnique({ where: { id: notification.id } });
      if (fresh?.status === EventNotificationStatus.SENT) {
        throw new BadRequestException("Notification has already been sent successfully and cannot be retried.");
      }
      if (fresh?.status === EventNotificationStatus.DISPATCHED || fresh?.deliveryClaimToken !== null) {
        throw new ConflictException("Notification is currently being dispatched. Please wait for the current attempt to finish.");
      }
      throw new BadRequestException("Notification is not in a retryable state.");
    }

    let job;
    try {
      if (notification.type === EventNotificationType.INVITATION) {
        job = await this.emailQueue.add(
          "send-invitation-email",
          {
            eventId,
            ticketId: notification.ticket!.id,
            notificationId: notification.id,
            email: notification.ticket!.email,
            fullName: notification.ticket!.fullName,
            studentId: notification.ticket!.studentId,
            ticketCode: notification.ticket!.ticketCode,
            dispatchToken,
          },
          {
            jobId,
            attempts: 3,
            backoff: { type: "exponential", delay: 3000 },
            removeOnComplete: true,
          },
        );
      } else if (notification.type === EventNotificationType.ACCEPTANCE) {
        job = await this.emailQueue.add(
          "send-acceptance-email",
          {
            eventId,
            submissionId: notification.submission!.id,
            ticketId: notification.ticketId || undefined,
            notificationId: notification.id,
            email: notification.submission!.email,
            fullName: notification.submission!.fullName,
            studentId: notification.submission!.studentId,
            dispatchToken,
          },
          {
            jobId,
            attempts: 3,
            backoff: { type: "exponential", delay: 3000 },
            removeOnComplete: true,
          },
        );
      } else if (notification.type === EventNotificationType.SEAT_ASSIGNED) {
        job = await this.emailQueue.add(
          "send-seat-assigned-email",
          {
            eventId,
            ticketId: notification.ticket!.id,
            submissionId: notification.submissionId || undefined,
            notificationId: notification.id,
            email: notification.ticket!.email,
            fullName: notification.ticket!.fullName,
            studentId: notification.ticket!.studentId,
            ticketCode: notification.ticket!.ticketCode,
            seatNumber: notification.ticket!.seatNumber,
            dispatchToken,
          },
          {
            jobId,
            attempts: 3,
            backoff: { type: "exponential", delay: 3000 },
            removeOnComplete: true,
          },
        );
      } else {
        job = await this.emailQueue.add(
          "send-rejection-email",
          {
            eventId,
            submissionId: notification.submission!.id,
            notificationId: notification.id,
            email: notification.submission!.email,
            fullName: notification.submission!.fullName,
            studentId: notification.submission!.studentId,
            dispatchToken,
          },
          {
            jobId,
            attempts: 3,
            backoff: { type: "exponential", delay: 3000 },
            removeOnComplete: true,
          },
        );
      }
    } catch (queueErr: any) {
      this.logger.error(`Failed to queue notification ${notification.id}: ${queueErr.message}`);
      await this.prisma.eventNotification.updateMany({
        where: { id: notification.id, dispatchToken, status: EventNotificationStatus.DISPATCHED },
        data: {
          status: EventNotificationStatus.FAILED,
          lastError: `Queue dispatch error: ${queueErr.message}`,
        },
      });
      throw queueErr;
    }

    await this.audit.logAction({
      actorId: userId,
      actor: "Staff",
      action: "event.notification.retry",
      target: `EventNotification:${notification.id}`,
      metadata: JSON.stringify({ eventId, type: notification.type, recipient: notification.recipientEmail }),
    });

    return {
      success: true,
      message: `${notification.type} notification has been queued for redelivery.`,
      jobId: job.id,
    };
  }

  async resendNotification(eventId: string, notificationId: string, userId: string) {
    const event = await this.prisma.event.findUnique({ where: { id: eventId } });
    if (!event) throw new NotFoundException(`Event not found: ${eventId}`);
    if (event.status === EventStatus.Cancelled) {
      throw new BadRequestException("Cannot resend notification for a cancelled event.");
    }
    if (event.status === EventStatus.Draft) {
      throw new BadRequestException("Cannot resend notification for a draft event.");
    }

    const notification = await this.prisma.eventNotification.findUnique({
      where: { id: notificationId },
      include: { ticket: true, submission: true },
    });

    if (!notification || notification.eventId !== eventId) {
      throw new NotFoundException(`Notification not found: ${notificationId}`);
    }

    if (notification.type === EventNotificationType.INVITATION) {
      if (event.status !== EventStatus.Published) {
        throw new BadRequestException("Cannot resend invitation for an event that is not Published.");
      }
      if (!notification.ticket || notification.ticket.status !== EventTicketStatus.Active) {
        throw new BadRequestException("Associated ticket is not active.");
      }
    } else {
      if (event.status !== EventStatus.Published && event.status !== EventStatus.Ended) {
        throw new BadRequestException(`Cannot resend outcome notification for an event with status ${event.status}.`);
      }
    }

    // Atomic claim for intentional resend:
    // Requires deliveryClaimToken is null, and status in [SENT, FAILED, PENDING].
    // Increments resendCount and assigns a new dispatchToken.
    const dispatchToken = randomUUID();
    const jobId = `resend-${notification.type.toLowerCase()}-${notification.id}-${Date.now()}`;
    const claim = await this.prisma.eventNotification.updateMany({
      where: {
        id: notification.id,
        deliveryClaimToken: null,
        status: { in: [EventNotificationStatus.SENT, EventNotificationStatus.FAILED, EventNotificationStatus.PENDING] },
      },
      data: {
        status: EventNotificationStatus.DISPATCHED,
        dispatchToken,
        dispatchedAt: new Date(),
        jobId,
        resendCount: { increment: 1 },
        lastError: null,
      },
    });

    if (claim.count === 0) {
      throw new ConflictException(
        "Notification is currently being dispatched or delivered. Please wait for the current attempt to finish before resending.",
      );
    }

    let job;
    try {
      if (notification.type === EventNotificationType.INVITATION) {
        job = await this.emailQueue.add(
          "send-invitation-email",
          {
            eventId,
            ticketId: notification.ticket!.id,
            notificationId: notification.id,
            email: notification.ticket!.email,
            fullName: notification.ticket!.fullName,
            studentId: notification.ticket!.studentId,
            ticketCode: notification.ticket!.ticketCode,
            forceResend: true,
            dispatchToken,
          },
          {
            jobId,
            attempts: 3,
            backoff: { type: "exponential", delay: 3000 },
            removeOnComplete: true,
          },
        );
      } else if (notification.type === EventNotificationType.ACCEPTANCE) {
        job = await this.emailQueue.add(
          "send-acceptance-email",
          {
            eventId,
            submissionId: notification.submission!.id,
            ticketId: notification.ticketId || undefined,
            notificationId: notification.id,
            email: notification.submission!.email,
            fullName: notification.submission!.fullName,
            studentId: notification.submission!.studentId,
            forceResend: true,
            dispatchToken,
          },
          {
            jobId,
            attempts: 3,
            backoff: { type: "exponential", delay: 3000 },
            removeOnComplete: true,
          },
        );
      } else if (notification.type === EventNotificationType.SEAT_ASSIGNED) {
        job = await this.emailQueue.add(
          "send-seat-assigned-email",
          {
            eventId,
            ticketId: notification.ticket!.id,
            submissionId: notification.submissionId || undefined,
            notificationId: notification.id,
            email: notification.ticket!.email,
            fullName: notification.ticket!.fullName,
            studentId: notification.ticket!.studentId,
            ticketCode: notification.ticket!.ticketCode,
            seatNumber: notification.ticket!.seatNumber,
            forceResend: true,
            dispatchToken,
          },
          {
            jobId,
            attempts: 3,
            backoff: { type: "exponential", delay: 3000 },
            removeOnComplete: true,
          },
        );
      } else {
        job = await this.emailQueue.add(
          "send-rejection-email",
          {
            eventId,
            submissionId: notification.submission!.id,
            notificationId: notification.id,
            email: notification.submission!.email,
            fullName: notification.submission!.fullName,
            studentId: notification.submission!.studentId,
            forceResend: true,
            dispatchToken,
          },
          {
            jobId,
            attempts: 3,
            backoff: { type: "exponential", delay: 3000 },
            removeOnComplete: true,
          },
        );
      }
    } catch (queueErr: any) {
      await this.prisma.eventNotification.updateMany({
        where: { id: notification.id, dispatchToken, status: EventNotificationStatus.DISPATCHED },
        data: {
          status: EventNotificationStatus.FAILED,
          lastError: `Queue dispatch error: ${queueErr.message}`,
        },
      });
      throw queueErr;
    }

    await this.audit.logAction({
      actorId: userId,
      actor: "Staff",
      action: "event.notification.resend",
      target: `EventNotification:${notification.id}`,
      metadata: JSON.stringify({ eventId, type: notification.type, recipient: notification.recipientEmail }),
    });

    return {
      success: true,
      message: `${notification.type} notification has been queued for resending.`,
      jobId: job.id,
    };
  }

  async reconcilePendingNotifications(options?: {
    staleAgeMs?: number;
    batchSize?: number;
    eventId?: string;
  }) {
    const staleAgeMs = options?.staleAgeMs ?? 15000;
    const batchSize = options?.batchSize ?? 50;
    const cutoff = new Date(Date.now() - staleAgeMs);

    const now = new Date();

    // Durable crash recovery: query both PENDING (never enqueued) and stale DISPATCHED
    // A DISPATCHED notification is eligible if:
    // 1) deliveryClaimToken is null and updatedAt <= cutoff, OR
    // 2) deliveryClaimExpiresAt is past (worker abandoned / crashed during delivery lease) and updatedAt <= cutoff
    const candidates = await this.prisma.eventNotification.findMany({
      where: {
        OR: [
          { status: EventNotificationStatus.PENDING, createdAt: { lte: cutoff } },
          {
            status: EventNotificationStatus.DISPATCHED,
            deliveryClaimToken: null,
            updatedAt: { lte: cutoff },
          },
          {
            status: EventNotificationStatus.DISPATCHED,
            deliveryClaimExpiresAt: { lte: now },
            updatedAt: { lte: cutoff },
          },
        ],
        ...(options?.eventId ? { eventId: options.eventId } : {}),
      },
      include: {
        event: { include: { emailSettings: true } },
        submission: true,
        ticket: true,
      },
      take: batchSize,
      orderBy: { createdAt: "asc" },
    });

    let recoveredCount = 0;

    for (const notif of candidates) {
      // If notification is already DISPATCHED and has a jobId, inspect BullMQ job state
      if (notif.status === EventNotificationStatus.DISPATCHED && notif.jobId) {
        try {
          const existingJob = await this.emailQueue.getJob(notif.jobId);
          if (existingJob) {
            const state = await existingJob.getState();
            if (state === "active" || state === "waiting" || state === "delayed") {
              // Job is currently live in BullMQ, do NOT duplicate dispatch
              continue;
            }
          }
        } catch (jobCheckErr: any) {
          this.logger.warn(`Could not inspect job state for ${notif.jobId}: ${jobCheckErr.message}`);
        }
      }

      // Atomic recovery lease: compare exact previously observed state (status, dispatchToken, updatedAt, and claim/lease)
      const dispatchToken = randomUUID();
      const claim = await this.prisma.eventNotification.updateMany({
        where: {
          id: notif.id,
          status: notif.status,
          dispatchToken: notif.dispatchToken,
          updatedAt: notif.updatedAt,
          OR: [
            { deliveryClaimToken: null },
            { deliveryClaimExpiresAt: { lte: now } },
          ],
        },
        data: {
          status: EventNotificationStatus.DISPATCHED,
          dispatchToken,
          deliveryClaimToken: null,
          deliveryClaimExpiresAt: null,
          dispatchedAt: new Date(),
          lastError: null,
        },
      });
      if (claim.count === 0) continue; // Lost race or state changed since read

      const event = notif.event;
      const settings = event.emailSettings;

      // Event lifecycle check
      if (event.status === EventStatus.Cancelled || event.status === EventStatus.Draft) {
        await this.prisma.eventNotification.updateMany({
          where: { id: notif.id, dispatchToken, status: EventNotificationStatus.DISPATCHED },
          data: {
            status: EventNotificationStatus.FAILED,
            lastError: `Event status is ${event.status}`,
          },
        });
        continue;
      }

      try {
        if (notif.type === EventNotificationType.INVITATION) {
          if (event.status !== EventStatus.Published) {
            await this.prisma.eventNotification.updateMany({
              where: { id: notif.id, dispatchToken, status: EventNotificationStatus.DISPATCHED },
              data: {
                status: EventNotificationStatus.FAILED,
                lastError: `Cannot deliver invitations while event is ${event.status}`,
              },
            });
            continue;
          }
          if (!notif.ticket || notif.ticket.status !== EventTicketStatus.Active) {
            await this.prisma.eventNotification.updateMany({
              where: { id: notif.id, dispatchToken, status: EventNotificationStatus.DISPATCHED },
              data: {
                status: EventNotificationStatus.FAILED,
                lastError: "Associated ticket is not active",
              },
            });
            continue;
          }
          if (settings && !settings.sendInvitationEmail) {
            await this.prisma.eventNotification.updateMany({
              where: { id: notif.id, dispatchToken, status: EventNotificationStatus.DISPATCHED },
              data: {
                status: EventNotificationStatus.FAILED,
                lastError: "Email delivery disabled for event (sendInvitationEmail is false)",
              },
            });
            continue;
          }

          const jobId = `reconcile-invite-${notif.id}-${Date.now()}`;
          await this.emailQueue.add(
            "send-invitation-email",
            {
              eventId: notif.eventId,
              ticketId: notif.ticket.id,
              notificationId: notif.id,
              email: notif.recipientEmail,
              fullName: notif.ticket.fullName,
              studentId: notif.ticket.studentId,
              ticketCode: notif.ticket.ticketCode,
              dispatchToken,
            },
            {
              jobId,
              attempts: 3,
              backoff: { type: "exponential", delay: 3000 },
              removeOnComplete: true,
            },
          );
          await this.prisma.eventNotification.updateMany({
            where: { id: notif.id, dispatchToken, status: EventNotificationStatus.DISPATCHED },
            data: { jobId },
          });
          recoveredCount++;
        } else if (notif.type === EventNotificationType.ACCEPTANCE) {
          if (event.status !== EventStatus.Published && event.status !== EventStatus.Ended) {
            await this.prisma.eventNotification.updateMany({
              where: { id: notif.id, dispatchToken, status: EventNotificationStatus.DISPATCHED },
              data: {
                status: EventNotificationStatus.FAILED,
                lastError: `Event status is ${event.status}`,
              },
            });
            continue;
          }
          if (!notif.submission || notif.submission.status !== EventSubmissionStatus.Accepted) {
            await this.prisma.eventNotification.updateMany({
              where: { id: notif.id, dispatchToken, status: EventNotificationStatus.DISPATCHED },
              data: {
                status: EventNotificationStatus.FAILED,
                lastError: "Associated submission is not accepted",
              },
            });
            continue;
          }
          if (settings && !settings.sendAcceptanceEmail) {
            await this.prisma.eventNotification.updateMany({
              where: { id: notif.id, dispatchToken, status: EventNotificationStatus.DISPATCHED },
              data: {
                status: EventNotificationStatus.FAILED,
                lastError: "Email delivery disabled for event (sendAcceptanceEmail is false)",
              },
            });
            continue;
          }

          const jobId = `reconcile-accept-${notif.id}-${Date.now()}`;
          await this.emailQueue.add(
            "send-acceptance-email",
            {
              eventId: notif.eventId,
              submissionId: notif.submission.id,
              ticketId: notif.ticketId || undefined,
              notificationId: notif.id,
              email: notif.recipientEmail,
              fullName: notif.submission.fullName,
              studentId: notif.submission.studentId,
              dispatchToken,
            },
            {
              jobId,
              attempts: 3,
              backoff: { type: "exponential", delay: 3000 },
              removeOnComplete: true,
            },
          );
          await this.prisma.eventNotification.updateMany({
            where: { id: notif.id, dispatchToken, status: EventNotificationStatus.DISPATCHED },
            data: { jobId },
          });
          recoveredCount++;
        } else if (notif.type === EventNotificationType.SEAT_ASSIGNED) {
          if (event.status !== EventStatus.Published && event.status !== EventStatus.Ended) {
            await this.prisma.eventNotification.updateMany({
              where: { id: notif.id, dispatchToken, status: EventNotificationStatus.DISPATCHED },
              data: {
                status: EventNotificationStatus.FAILED,
                lastError: `Event status is ${event.status}`,
              },
            });
            continue;
          }
          if (!notif.ticket || notif.ticket.status !== EventTicketStatus.Active) {
            await this.prisma.eventNotification.updateMany({
              where: { id: notif.id, dispatchToken, status: EventNotificationStatus.DISPATCHED },
              data: {
                status: EventNotificationStatus.FAILED,
                lastError: "Associated ticket is not active",
              },
            });
            continue;
          }

          const jobId = `reconcile-seat-${notif.id}-${Date.now()}`;
          await this.emailQueue.add(
            "send-seat-assigned-email",
            {
              eventId: notif.eventId,
              ticketId: notif.ticket.id,
              submissionId: notif.submissionId || undefined,
              notificationId: notif.id,
              email: notif.recipientEmail,
              fullName: notif.ticket.fullName,
              studentId: notif.ticket.studentId,
              ticketCode: notif.ticket.ticketCode,
              seatNumber: notif.ticket.seatNumber,
              dispatchToken,
            },
            {
              jobId,
              attempts: 3,
              backoff: { type: "exponential", delay: 3000 },
              removeOnComplete: true,
            },
          );
          await this.prisma.eventNotification.updateMany({
            where: { id: notif.id, dispatchToken, status: EventNotificationStatus.DISPATCHED },
            data: { jobId },
          });
          recoveredCount++;
        } else {
          if (event.status !== EventStatus.Published && event.status !== EventStatus.Ended) {
            await this.prisma.eventNotification.updateMany({
              where: { id: notif.id, dispatchToken, status: EventNotificationStatus.DISPATCHED },
              data: {
                status: EventNotificationStatus.FAILED,
                lastError: `Event status is ${event.status}`,
              },
            });
            continue;
          }
          if (!notif.submission || notif.submission.status !== EventSubmissionStatus.Rejected) {
            await this.prisma.eventNotification.updateMany({
              where: { id: notif.id, dispatchToken, status: EventNotificationStatus.DISPATCHED },
              data: {
                status: EventNotificationStatus.FAILED,
                lastError: "Associated submission is not rejected",
              },
            });
            continue;
          }
          if (settings && !settings.sendRejectionEmail) {
            await this.prisma.eventNotification.updateMany({
              where: { id: notif.id, dispatchToken, status: EventNotificationStatus.DISPATCHED },
              data: {
                status: EventNotificationStatus.FAILED,
                lastError: "Email delivery disabled for event (sendRejectionEmail is false)",
              },
            });
            continue;
          }

          const jobId = `reconcile-reject-${notif.id}-${Date.now()}`;
          await this.emailQueue.add(
            "send-rejection-email",
            {
              eventId: notif.eventId,
              submissionId: notif.submission.id,
              notificationId: notif.id,
              email: notif.recipientEmail,
              fullName: notif.submission.fullName,
              studentId: notif.submission.studentId,
              dispatchToken,
            },
            {
              jobId,
              attempts: 3,
              backoff: { type: "exponential", delay: 3000 },
              removeOnComplete: true,
            },
          );
          await this.prisma.eventNotification.updateMany({
            where: { id: notif.id, dispatchToken, status: EventNotificationStatus.DISPATCHED },
            data: { jobId },
          });
          recoveredCount++;
        }
      } catch (queueErr: any) {
        this.logger.error(`Failed to reconcile notification ${notif.id}: ${queueErr.message}`);
        await this.prisma.eventNotification.updateMany({
          where: { id: notif.id, dispatchToken, status: EventNotificationStatus.DISPATCHED },
          data: {
            status: EventNotificationStatus.FAILED,
            lastError: `Queue dispatch error during reconciliation: ${queueErr.message}`,
          },
        });
      }
    }

    if (recoveredCount > 0) {
      await this.audit.logAction({
        actorId: "system",
        actor: "System",
        action: "event.notification.reconcile",
        target: options?.eventId ? `Event:${options.eventId}` : "EventNotification:All",
        metadata: JSON.stringify({ recoveredCount, staleAgeMs }),
      });
    }

    return { recoveredCount };
  }

  async getEventNotifications(
    eventId: string,
    query?: {
      status?: EventNotificationStatus;
      type?: EventNotificationType;
      page?: number;
      limit?: number;
    },
  ) {
    const page = Math.max(1, Number(query?.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(query?.limit) || 20));
    const skip = (page - 1) * limit;

    const where: Prisma.EventNotificationWhereInput = {
      eventId,
      ...(query?.status ? { status: query.status } : {}),
      ...(query?.type ? { type: query.type } : {}),
    };

    const [total, data] = await Promise.all([
      this.prisma.eventNotification.count({ where }),
      this.prisma.eventNotification.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip,
        take: limit,
      }),
    ]);

    return {
      data,
      meta: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  async exportEventsToExcel(query: { search?: string; status?: EventStatus; columns?: string }): Promise<Buffer> {
    const where: Prisma.EventWhereInput = {};
    if (query.status) {
      where.status = query.status;
    }
    if (query.search) {
      const s = query.search.trim();
      where.OR = [
        { title: { contains: s } },
        { location: { contains: s } },
        { description: { contains: s } },
      ];
    }

    const events = await this.prisma.event.findMany({
      where,
      orderBy: { startDate: "desc" },
      include: {
        _count: {
          select: {
            submissions: true,
            tickets: true,
          },
        },
      },
    });

    const eventIds = events.map((e) => e.id);
    const ticketStats = await this.prisma.eventTicket.groupBy({
      by: ["eventId", "isCheckedIn", "status"],
      where: { eventId: { in: eventIds } },
      _count: { _all: true },
    });

    const statsMap: Record<string, { acceptedCount: number; checkedInCount: number }> = {};
    for (const stat of ticketStats) {
      if (!statsMap[stat.eventId]) {
        statsMap[stat.eventId] = { acceptedCount: 0, checkedInCount: 0 };
      }
      if (stat.status === EventTicketStatus.Active) {
        statsMap[stat.eventId].acceptedCount += stat._count._all;
        if (stat.isCheckedIn) {
          statsMap[stat.eventId].checkedInCount += stat._count._all;
        }
      }
    }

    const rows = events.map((e) => {
      const stats = statsMap[e.id] || { acceptedCount: 0, checkedInCount: 0 };
      const attendanceRate =
        stats.acceptedCount > 0
          ? `${Math.round((stats.checkedInCount / stats.acceptedCount) * 1000) / 10}%`
          : "0%";

      return {
        id: e.id,
        title: e.title,
        location: e.location,
        audienceMode: e.audienceMode,
        capacity: e.capacity !== null && e.capacity !== undefined ? e.capacity : "Unlimited",
        universityCapacity: e.universityCapacity !== null && e.universityCapacity !== undefined ? e.universityCapacity : "Unlimited",
        externalCapacity: e.externalCapacity !== null && e.externalCapacity !== undefined ? e.externalCapacity : "Unlimited",
        status: e.status,
        startDate: e.startDate ? e.startDate.toISOString().slice(0, 19).replace("T", " ") : "",
        endDate: e.endDate ? e.endDate.toISOString().slice(0, 19).replace("T", " ") : "",
        registrationOpenAt: e.registrationOpenAt ? e.registrationOpenAt.toISOString().slice(0, 19).replace("T", " ") : "",
        registrationCloseAt: e.registrationCloseAt ? e.registrationCloseAt.toISOString().slice(0, 19).replace("T", " ") : "",
        registeredCount: e._count.submissions,
        acceptedCount: stats.acceptedCount,
        checkedInCount: stats.checkedInCount,
        attendanceRate,
        createdAt: e.createdAt ? e.createdAt.toISOString().slice(0, 10) : "",
      };
    });

    const columns = [
      { header: "Event ID", key: "id", width: 26 },
      { header: "Event Title", key: "title", width: 30 },
      { header: "Location / Venue", key: "location", width: 24 },
      { header: "Audience Mode", key: "audienceMode", width: 20 },
      { header: "Total Capacity", key: "capacity", width: 16 },
      { header: "University Capacity", key: "universityCapacity", width: 20 },
      { header: "External Capacity", key: "externalCapacity", width: 18 },
      { header: "Status", key: "status", width: 14 },
      { header: "Start Date (UTC)", key: "startDate", width: 20 },
      { header: "End Date (UTC)", key: "endDate", width: 20 },
      { header: "Registration Open", key: "registrationOpenAt", width: 20 },
      { header: "Registration Close", key: "registrationCloseAt", width: 20 },
      { header: "Total Registrations", key: "registeredCount", width: 20 },
      { header: "Active Tickets", key: "acceptedCount", width: 16 },
      { header: "Checked In Count", key: "checkedInCount", width: 18 },
      { header: "Attendance Rate", key: "attendanceRate", width: 16 },
      { header: "Created Date", key: "createdAt", width: 14 },
    ];

    const { activeColumns } = filterAndValidateColumns(columns, query.columns);
    const exporter = this.excelExportService || new ExcelExportService();
    return exporter.generateWorkbook({
      sheetName: "Events",
      columns: activeColumns,
      rows,
      textColumnKeys: ["id"],
    });
  }

  async exportSubmissionsToExcel(
    eventId: string,
    filters?: { status?: EventSubmissionStatus; search?: string; columns?: string },
  ): Promise<Buffer> {
    const event = await this.prisma.event.findUnique({
      where: { id: eventId },
      include: {
        form: {
          include: {
            questions: {
              where: { enabled: true },
              orderBy: { order: "asc" },
            },
          },
        },
      },
    });
    if (!event) throw new NotFoundException(`Event not found: ${eventId}`);

    const where: Prisma.EventSubmissionWhereInput = { eventId };
    if (filters?.status) where.status = filters.status;
    if (filters?.search) {
      const s = filters.search.trim();
      where.OR = [
        { fullName: { contains: s } },
        { studentId: { contains: s } },
        { email: { contains: s } },
      ];
    }

    const [regConfig, submissions] = await Promise.all([
      this.getRegistrationConfig(),
      this.prisma.eventSubmission.findMany({
        where,
        orderBy: { createdAt: "desc" },
        include: {
          reviewedBy: { select: { name: true } },
          ticket: true,
          answers: { orderBy: { order: "asc" } },
        },
      }),
    ]);

    const universityName = regConfig.universityName || "Obour University for Science and Technology";
    const affQuestion = event.form?.questions?.find((q) => q.systemKey === "affiliation");
    const configuredOptions = parseAffiliationOptions(
      affQuestion?.options,
      universityName,
      undefined,
      false,
    );

    const dynamicQuestions = (event.form?.questions || []).filter((q) => !q.isSystem);

    const columns = [
      { header: "Submission ID", key: "id", width: 26 },
      { header: "Full Name", key: "fullName", width: 24 },
      { header: "Student ID (OUST)", key: "studentId", width: 18 },
      { header: "Custom Academic Code", key: "customCode", width: 20 },
      { header: "Email Address", key: "email", width: 28 },
      { header: "Phone Number", key: "phone", width: 18 },
      { header: "Affiliation", key: "affiliation", width: 20 },
      { header: "University / Institution", key: "institution", width: 30 },
      { header: "National ID (Masked)", key: "nationalId", width: 22 },
      { header: "Gender", key: "gender", width: 12 },
      { header: "Faculty / Department", key: "faculty", width: 22 },
      { header: "Academic Year", key: "academicYear", width: 16 },
      { header: "Review Status", key: "status", width: 16 },
      { header: "Issued Ticket Code", key: "ticketCode", width: 20 },
      { header: "Seat Number", key: "seatNumber", width: 14 },
      { header: "Reviewed By", key: "reviewedBy", width: 20 },
      { header: "Reviewed At (UTC)", key: "reviewedAt", width: 20 },
      { header: "Submitted At (UTC)", key: "createdAt", width: 20 },
      ...dynamicQuestions.map((q) => ({
        header: q.title,
        key: `question_${q.id}`,
        width: 25,
      })),
    ];

    const rows = submissions.map((s) => {
      const answersMap: Record<string, string> = {};
      for (const a of s.answers) {
        if (a.questionId) {
          answersMap[`question_${a.questionId}`] = a.answer;
        }
      }

      const isInternal = s.affiliation === "INTERNAL" || (!s.affiliation && Boolean(s.studentId));
      const affiliationKey = s.affiliation || (isInternal ? "INTERNAL" : "OTHER");
      const affiliationLabel = getAffiliationDisplayLabel(affiliationKey, configuredOptions, universityName);
      const customCode = (s as any).customCode || s.answers.find((a) => a.systemKey === "customCode")?.answer || "";

      return {
        id: s.id,
        fullName: s.fullName,
        studentId: s.studentId || "",
        customCode,
        email: s.email,
        phone: s.phone || "",
        affiliation: affiliationLabel,
        institution: s.institution || (!isInternal ? "External Institution" : universityName),
        nationalId: s.nationalId ? `***${s.nationalId.slice(-4)}` : "",
        gender: s.gender || "",
        faculty: s.faculty || "",
        academicYear: s.academicYear || "",
        status: s.status,
        ticketCode: s.ticket?.ticketCode || "",
        seatNumber: s.ticket?.seatNumber || "",
        reviewedBy: s.reviewedBy?.name || "",
        reviewedAt: s.reviewedAt ? s.reviewedAt.toISOString().slice(0, 19).replace("T", " ") : "",
        createdAt: s.createdAt ? s.createdAt.toISOString().slice(0, 19).replace("T", " ") : "",
        ...answersMap,
      };
    });

    const { activeColumns } = filterAndValidateColumns(columns, filters?.columns);
    const exporter = this.excelExportService || new ExcelExportService();
    return exporter.generateWorkbook({
      sheetName: "Submissions",
      columns: activeColumns,
      rows,
      textColumnKeys: ["id", "studentId", "customCode", "phone", "nationalId", "ticketCode", "seatNumber"],
    });
  }

  async exportAttendanceToExcel(
    eventId: string,
    filters?: {
      search?: string;
      status?: EventTicketStatus;
      source?: EventTicketSource;
      isCheckedIn?: string;
      columns?: string;
    },
  ): Promise<Buffer> {
    const event = await this.prisma.event.findUnique({ where: { id: eventId } });
    if (!event) throw new NotFoundException(`Event not found: ${eventId}`);

    const where: Prisma.EventTicketWhereInput = { eventId };
    if (filters?.status) where.status = filters.status;
    if (filters?.source) where.source = filters.source;
    if (filters?.isCheckedIn !== undefined) {
      where.isCheckedIn = filters.isCheckedIn === "true";
    }
    if (filters?.search) {
      const s = filters.search.trim();
      where.OR = [
        { fullName: { contains: s } },
        { email: { contains: s } },
        { ticketCode: { contains: s } },
        { studentId: { contains: s } },
      ];
    }

    const [regConfig, form, tickets] = await Promise.all([
      this.getRegistrationConfig(),
      this.prisma.eventForm.findUnique({
        where: { eventId },
        include: { questions: { where: { systemKey: "affiliation" } } },
      }),
      this.prisma.eventTicket.findMany({
        where,
        orderBy: [{ isCheckedIn: "desc" }, { fullName: "asc" }],
        include: { checkedInBy: { select: { name: true } } },
      }),
    ]);

    const universityName = regConfig.universityName || "Obour University for Science and Technology";
    const affQuestion = form?.questions?.[0];
    const configuredOptions = parseAffiliationOptions(
      affQuestion?.options,
      universityName,
      undefined,
      false,
    );

    const columns = [
      { header: "Ticket ID", key: "id", width: 26 },
      { header: "Full Name", key: "fullName", width: 24 },
      { header: "Ticket Code", key: "ticketCode", width: 20 },
      { header: "Student ID (OUST)", key: "studentId", width: 18 },
      { header: "Custom Code", key: "customCode", width: 18 },
      { header: "Email Address", key: "email", width: 28 },
      { header: "Phone Number", key: "phone", width: 18 },
      { header: "Affiliation", key: "affiliation", width: 18 },
      { header: "University / Institution", key: "institution", width: 30 },
      { header: "Faculty", key: "faculty", width: 20 },
      { header: "Academic Year", key: "academicYear", width: 16 },
      { header: "Attendee Type", key: "attendeeType", width: 16 },
      { header: "Ticket Source", key: "source", width: 20 },
      { header: "Ticket Status", key: "status", width: 16 },
      { header: "Checked In", key: "isCheckedIn", width: 14 },
      { header: "Arrival Time (UTC)", key: "checkedInAt", width: 20 },
      { header: "Check-in Staff Operator", key: "checkedInBy", width: 22 },
      { header: "Seat Number", key: "seatNumber", width: 14 },
      { header: "Invitation Sent At (UTC)", key: "invitationSentAt", width: 22 },
      { header: "Delivery Error", key: "invitationError", width: 24 },
    ];

    const rows = tickets.map((t) => {
      const isInternal = t.affiliation === "INTERNAL" || (!t.affiliation && Boolean(t.studentId));
      const affiliationKey = t.affiliation || (isInternal ? "INTERNAL" : "OTHER");
      const affiliationLabel = getAffiliationDisplayLabel(affiliationKey, configuredOptions, universityName);

      return {
        id: t.id,
        fullName: t.fullName,
        ticketCode: t.ticketCode,
        studentId: t.studentId || "",
        customCode: (t as any).customCode || "",
        email: t.email,
        phone: t.phone || "",
        affiliation: affiliationLabel,
        institution: t.institution || (!isInternal ? "External Institution" : universityName),
        faculty: (t as any).faculty || "",
        academicYear: (t as any).academicYear || "",
        attendeeType: t.attendeeType,
        source: t.source,
        status: t.status,
        isCheckedIn: t.isCheckedIn ? "Yes" : "No",
        checkedInAt: t.checkedInAt ? t.checkedInAt.toISOString().slice(0, 19).replace("T", " ") : "",
        checkedInBy: t.checkedInBy?.name || "",
        seatNumber: t.seatNumber || "",
        invitationSentAt: t.invitationSentAt ? t.invitationSentAt.toISOString().slice(0, 19).replace("T", " ") : "",
        invitationError: t.invitationError || "",
      };
    });

    const { activeColumns } = filterAndValidateColumns(columns, filters?.columns);
    const exporter = this.excelExportService || new ExcelExportService();
    return exporter.generateWorkbook({
      sheetName: "Attendance",
      columns: activeColumns,
      rows,
      textColumnKeys: ["id", "ticketCode", "studentId", "customCode", "phone", "seatNumber"],
    });
  }

  async exportInvitationsToExcel(
    eventId: string,
    filters?: { search?: string; status?: EventTicketStatus; columns?: string },
  ): Promise<Buffer> {
    const [event, regConfig, form] = await Promise.all([
      this.prisma.event.findUnique({ where: { id: eventId } }),
      this.getRegistrationConfig(),
      this.prisma.eventForm.findUnique({
        where: { eventId },
        include: { questions: { where: { systemKey: "affiliation" } } },
      }),
    ]);
    if (!event) throw new NotFoundException(`Event not found: ${eventId}`);

    const universityName = regConfig.universityName || "Obour University for Science and Technology";
    const affQuestion = form?.questions?.[0];
    const configuredOptions = parseAffiliationOptions(
      affQuestion?.options,
      universityName,
      undefined,
      false,
    );

    const where: Prisma.EventTicketWhereInput = { eventId };
    if (filters?.status) where.status = filters.status;
    if (filters?.search) {
      const s = filters.search.trim();
      where.OR = [
        { fullName: { contains: s } },
        { email: { contains: s } },
        { ticketCode: { contains: s } },
        { studentId: { contains: s } },
      ];
    }

    const tickets = await this.prisma.eventTicket.findMany({
      where,
      orderBy: { createdAt: "desc" },
    });

    const columns = [
      { header: "Ticket Code", key: "ticketCode", width: 20 },
      { header: "Full Name", key: "fullName", width: 24 },
      { header: "Email Address", key: "email", width: 28 },
      { header: "Phone Number", key: "phone", width: 18 },
      { header: "Student ID (OUST)", key: "studentId", width: 18 },
      { header: "Custom Code", key: "customCode", width: 18 },
      { header: "Attendee Type", key: "attendeeType", width: 16 },
      { header: "Affiliation", key: "affiliation", width: 16 },
      { header: "Institution", key: "institution", width: 30 },
      { header: "Ticket Status", key: "status", width: 16 },
      { header: "Seat Number", key: "seatNumber", width: 14 },
      { header: "Invitation Sent At (UTC)", key: "invitationSentAt", width: 24 },
      { header: "Delivery Status", key: "deliveryStatus", width: 16 },
      { header: "Delivery Error", key: "invitationError", width: 30 },
      { header: "Issued Date (UTC)", key: "createdAt", width: 20 },
    ];

    const rows = tickets.map((t) => {
      let deliveryStatus = "Pending";
      if (t.invitationError) deliveryStatus = "Failed";
      else if (t.invitationSentAt) deliveryStatus = "Delivered";

      const isInternal = t.affiliation === "INTERNAL" || (!t.affiliation && Boolean(t.studentId));
      const affiliationKey = t.affiliation || (isInternal ? "INTERNAL" : "EXTERNAL");
      const affiliationLabel = getAffiliationDisplayLabel(affiliationKey, configuredOptions, universityName);

      return {
        ticketCode: t.ticketCode,
        fullName: t.fullName,
        email: t.email,
        phone: t.phone || "",
        studentId: t.studentId || "",
        customCode: (t as any).customCode || "",
        attendeeType: t.attendeeType,
        affiliation: affiliationLabel,
        institution: t.institution || (!isInternal ? "External Institution" : universityName),
        status: t.status,
        seatNumber: t.seatNumber || "",
        invitationSentAt: t.invitationSentAt ? t.invitationSentAt.toISOString().slice(0, 19).replace("T", " ") : "",
        deliveryStatus,
        invitationError: t.invitationError || "",
        createdAt: t.createdAt ? t.createdAt.toISOString().slice(0, 19).replace("T", " ") : "",
      };
    });

    const { activeColumns } = filterAndValidateColumns(columns, filters?.columns);
    const exporter = this.excelExportService || new ExcelExportService();
    return exporter.generateWorkbook({
      sheetName: "Invitations",
      columns: activeColumns,
      rows,
      textColumnKeys: ["ticketCode", "studentId", "customCode", "phone", "seatNumber"],
    });
  }

  async exportCheckInRosterToExcel(
    eventId: string,
    filters?: { search?: string; isCheckedIn?: string; columns?: string },
  ): Promise<Buffer> {
    const [event, regConfig, form] = await Promise.all([
      this.prisma.event.findUnique({ where: { id: eventId } }),
      this.getRegistrationConfig(),
      this.prisma.eventForm.findUnique({
        where: { eventId },
        include: { questions: { where: { systemKey: "affiliation" } } },
      }),
    ]);
    if (!event) throw new NotFoundException(`Event not found: ${eventId}`);

    const universityName = regConfig.universityName || "Obour University for Science and Technology";
    const affQuestion = form?.questions?.[0];
    const configuredOptions = parseAffiliationOptions(
      affQuestion?.options,
      universityName,
      undefined,
      false,
    );

    const where: Prisma.EventTicketWhereInput = { eventId, status: EventTicketStatus.Active };
    if (filters?.isCheckedIn !== undefined && filters.isCheckedIn !== "" && filters.isCheckedIn !== "All") {
      where.isCheckedIn = filters.isCheckedIn === "true";
    }
    if (filters?.search) {
      const s = filters.search.trim();
      where.OR = [
        { fullName: { contains: s } },
        { email: { contains: s } },
        { ticketCode: { contains: s } },
        { studentId: { contains: s } },
      ];
    }

    const tickets = await this.prisma.eventTicket.findMany({
      where,
      orderBy: [{ isCheckedIn: "desc" }, { fullName: "asc" }],
      include: { checkedInBy: { select: { name: true } } },
    });

    const columns = [
      { header: "Ticket Code", key: "ticketCode", width: 20 },
      { header: "Full Name", key: "fullName", width: 24 },
      { header: "Student ID (OUST)", key: "studentId", width: 18 },
      { header: "Custom Code", key: "customCode", width: 18 },
      { header: "Email Address", key: "email", width: 28 },
      { header: "Phone Number", key: "phone", width: 18 },
      { header: "Attendee Type", key: "attendeeType", width: 16 },
      { header: "Affiliation", key: "affiliation", width: 16 },
      { header: "Institution", key: "institution", width: 30 },
      { header: "Assigned Seat", key: "seatNumber", width: 16 },
      { header: "Check-in Status", key: "isCheckedIn", width: 18 },
      { header: "Check-in Time (UTC)", key: "checkedInAt", width: 22 },
      { header: "Verified By Staff", key: "checkedInBy", width: 22 },
    ];

    const rows = tickets.map((t) => {
      const isInternal = t.affiliation === "INTERNAL" || (!t.affiliation && Boolean(t.studentId));
      const affiliationKey = t.affiliation || (isInternal ? "INTERNAL" : "EXTERNAL");
      const affiliationLabel = getAffiliationDisplayLabel(affiliationKey, configuredOptions, universityName);

      return {
        ticketCode: t.ticketCode,
        fullName: t.fullName,
        studentId: t.studentId || "",
        customCode: (t as any).customCode || "",
        email: t.email,
        phone: t.phone || "",
        attendeeType: t.attendeeType,
        affiliation: affiliationLabel,
        institution: t.institution || (!isInternal ? "External Institution" : universityName),
        seatNumber: t.seatNumber || "",
        isCheckedIn: t.isCheckedIn ? "Checked In" : "Not Checked In",
        checkedInAt: t.checkedInAt ? t.checkedInAt.toISOString().slice(0, 19).replace("T", " ") : "",
        checkedInBy: t.checkedInBy?.name || "",
      };
    });

    const { activeColumns } = filterAndValidateColumns(columns, filters?.columns);
    const exporter = this.excelExportService || new ExcelExportService();
    return exporter.generateWorkbook({
      sheetName: "Check-In Roster",
      columns: activeColumns,
      rows,
      textColumnKeys: ["ticketCode", "studentId", "customCode", "phone", "seatNumber"],
    });
  }

  async exportSeatingToExcel(eventId: string, columnsParam?: string): Promise<Buffer> {
    const [event, regConfig, form] = await Promise.all([
      this.prisma.event.findUnique({
        where: { id: eventId },
        include: { venueTemplate: true },
      }),
      this.getRegistrationConfig(),
      this.prisma.eventForm.findUnique({
        where: { eventId },
        include: { questions: { where: { systemKey: "affiliation" } } },
      }),
    ]);
    if (!event) throw new NotFoundException(`Event not found: ${eventId}`);

    const universityName = regConfig.universityName || "Obour University for Science and Technology";
    const affQuestion = form?.questions?.[0];
    const configuredOptions = parseAffiliationOptions(
      affQuestion?.options,
      universityName,
      undefined,
      false,
    );

    const reservations = await this.prisma.eventSeatReservation.findMany({
      where: { eventId },
      include: {
        ticket: {
          select: {
            ticketCode: true,
            fullName: true,
            studentId: true,
            customCode: true,
            email: true,
            phone: true,
            attendeeType: true,
            affiliation: true,
            institution: true,
            gender: true,
            status: true,
            isCheckedIn: true,
            checkedInAt: true,
          },
        },
      },
      orderBy: [{ partitionId: "asc" }, { rowNumber: "asc" }, { seatIndex: "asc" }],
    });

    const columns = [
      { header: "Seat Number", key: "seatNumber", width: 16 },
      { header: "Partition / Section", key: "partitionId", width: 20 },
      { header: "Row Number", key: "rowNumber", width: 14 },
      { header: "Seat Index", key: "seatIndex", width: 14 },
      { header: "Section Gender", key: "gender", width: 16 },
      { header: "Allocation Status", key: "allocationStatus", width: 18 },
      { header: "Ticket Code", key: "ticketCode", width: 20 },
      { header: "Attendee Name", key: "fullName", width: 24 },
      { header: "Student ID (OUST)", key: "studentId", width: 18 },
      { header: "Custom Code", key: "customCode", width: 18 },
      { header: "Email Address", key: "email", width: 28 },
      { header: "Phone Number", key: "phone", width: 18 },
      { header: "Attendee Type", key: "attendeeType", width: 16 },
      { header: "Affiliation", key: "affiliation", width: 16 },
      { header: "Check-in Status", key: "isCheckedIn", width: 18 },
      { header: "Check-in Time (UTC)", key: "checkedInAt", width: 22 },
      { header: "Reservation Date (UTC)", key: "createdAt", width: 22 },
    ];

    const rows = reservations.map((r) => {
      const isInternal = r.ticket?.affiliation === "INTERNAL" || (!r.ticket?.affiliation && Boolean(r.ticket?.studentId));
      const affiliationKey = r.ticket?.affiliation || (isInternal ? "INTERNAL" : "EXTERNAL");
      const affiliationLabel = r.ticket ? getAffiliationDisplayLabel(affiliationKey, configuredOptions, universityName) : "";

      return {
        seatNumber: r.seatNumber,
        partitionId: r.partitionId,
        rowNumber: r.rowNumber,
        seatIndex: r.seatIndex,
        gender: r.gender || "Any",
        allocationStatus: r.ticket ? "Occupied" : "Available",
        ticketCode: r.ticket?.ticketCode || "",
        fullName: r.ticket?.fullName || "",
        studentId: r.ticket?.studentId || "",
        customCode: (r.ticket as any)?.customCode || "",
        email: r.ticket?.email || "",
        phone: r.ticket?.phone || "",
        attendeeType: r.ticket?.attendeeType || "",
        affiliation: affiliationLabel,
        isCheckedIn: r.ticket ? (r.ticket.isCheckedIn ? "Checked In" : "Not Checked In") : "",
        checkedInAt: r.ticket?.checkedInAt ? r.ticket.checkedInAt.toISOString().slice(0, 19).replace("T", " ") : "",
        createdAt: r.createdAt ? r.createdAt.toISOString().slice(0, 19).replace("T", " ") : "",
      };
    });

    const { activeColumns } = filterAndValidateColumns(columns, columnsParam);
    const exporter = this.excelExportService || new ExcelExportService();
    return exporter.generateWorkbook({
      sheetName: "Seating Layout",
      columns: activeColumns,
      rows,
      textColumnKeys: ["seatNumber", "ticketCode", "studentId", "customCode", "phone"],
    });
  }
}

