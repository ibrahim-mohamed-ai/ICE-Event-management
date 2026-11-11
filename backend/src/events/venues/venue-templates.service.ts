import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  Optional,
} from "@nestjs/common";
import { PrismaService } from "../../database/prisma.service";
import { AuditService } from "../../audit/audit.service";
import { ExcelExportService, filterAndValidateColumns } from "../../common/excel/excel-export.service";
import {
  CreateVenueTemplateDto,
  UpdateVenueTemplateDto,
} from "./dto/venue-template.dto";
import {
  generateVenueSeats,
  validateVenueLayout,
  VenueLayoutData,
} from "./venue-seating.helper";

@Injectable()
export class VenueTemplatesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    @Optional() private readonly excelExportService?: ExcelExportService,
  ) {}

  async listTemplates(onlyActive = false) {
    return this.prisma.venueTemplate.findMany({
      where: onlyActive ? { isActive: true } : undefined,
      orderBy: { name: "asc" },
      include: {
        _count: {
          select: { events: true },
        },
      },
    });
  }

  async getTemplateById(id: string) {
    const template = await this.prisma.venueTemplate.findUnique({
      where: { id },
      include: {
        _count: {
          select: { events: true },
        },
      },
    });
    if (!template) {
      throw new NotFoundException(`Venue template not found: ${id}`);
    }
    if (!template.hasSeatLayout || !template.layoutData) {
      return {
        ...template,
        totalSeats: 0,
        seats: [],
      };
    }
    const layout = template.layoutData as unknown as VenueLayoutData;
    const seats = generateVenueSeats(layout);

    return {
      ...template,
      totalSeats: seats.length,
      seats,
    };
  }

  async previewLayout(layout: VenueLayoutData) {
    const check = validateVenueLayout(layout);
    if (!check.valid) {
      throw new BadRequestException(check.error);
    }
    const seats = generateVenueSeats(layout);
    return {
      valid: true,
      totalSeats: seats.length,
      seats,
    };
  }

  async createTemplate(dto: CreateVenueTemplateDto, staffId: string, staffName = "Staff") {
    const hasSeatLayout = dto.hasSeatLayout !== false;
    let layoutData: any = null;
    if (hasSeatLayout) {
      if (!dto.layoutData) {
        throw new BadRequestException("Venue layout data is required when hasSeatLayout is true");
      }
      const check = validateVenueLayout(dto.layoutData);
      if (!check.valid) {
        throw new BadRequestException(check.error);
      }
      layoutData = dto.layoutData;
    }

    const existing = await this.prisma.venueTemplate.findUnique({
      where: { name: dto.name.trim() },
    });
    if (existing) {
      throw new ConflictException(`A venue template with name "${dto.name}" already exists.`);
    }

    const created = await this.prisma.venueTemplate.create({
      data: {
        name: dto.name.trim(),
        description: dto.description?.trim() || null,
        isActive: dto.isActive !== false,
        hasSeatLayout,
        partitionCount: dto.partitionCount ?? 1,
        layoutData: layoutData as any,
        notes: dto.notes?.trim() || null,
      },
    });

    await this.audit.logAction({
      actorId: staffId,
      actor: staffName,
      action: "venue.template.create",
      target: `VenueTemplate:${created.id}`,
      metadata: JSON.stringify({ name: created.name, partitionCount: created.partitionCount, hasSeatLayout }),
    });

    return created;
  }

  async updateTemplate(id: string, dto: UpdateVenueTemplateDto, staffId: string, staffName = "Staff") {
    const existing = await this.prisma.venueTemplate.findUnique({ where: { id } });
    if (!existing) {
      throw new NotFoundException(`Venue template not found: ${id}`);
    }

    if (dto.name && dto.name.trim().toLowerCase() !== existing.name.toLowerCase()) {
      const dup = await this.prisma.venueTemplate.findUnique({
        where: { name: dto.name.trim() },
      });
      if (dup) {
        throw new ConflictException(`A venue template with name "${dto.name}" already exists.`);
      }
    }

    const effectiveHasSeatLayout = dto.hasSeatLayout !== undefined ? dto.hasSeatLayout : existing.hasSeatLayout;
    let finalLayoutData: any = null;
    if (effectiveHasSeatLayout) {
      const candidateLayout = dto.layoutData || (existing.layoutData as unknown as VenueLayoutData);
      if (!candidateLayout) {
        throw new BadRequestException("Venue layout data is required when hasSeatLayout is true.");
      }
      const check = validateVenueLayout(candidateLayout);
      if (!check.valid) {
        throw new BadRequestException(check.error);
      }
      finalLayoutData = candidateLayout;
    }

    // Keep the venue template and every event linked to it in sync. Events store
    // a venueSnapshot for stable rendering, so updating only VenueTemplate would
    // otherwise leave previously-created events showing the old seat layout.
    const updated = await this.prisma.$transaction(async (tx) => {
      const venue = await tx.venueTemplate.update({
        where: { id },
        data: {
          name: dto.name !== undefined ? dto.name.trim() : existing.name,
          description: dto.description !== undefined ? dto.description?.trim() || null : existing.description,
          isActive: dto.isActive !== undefined ? dto.isActive : existing.isActive,
          hasSeatLayout: effectiveHasSeatLayout,
          partitionCount: dto.partitionCount !== undefined ? dto.partitionCount : existing.partitionCount,
          layoutData: finalLayoutData as any,
          notes: dto.notes !== undefined ? dto.notes?.trim() || null : existing.notes,
        },
      });

      const venueSnapshot = {
        templateId: venue.id,
        name: venue.name,
        description: venue.description,
        notes: venue.notes,
        partitionCount: venue.partitionCount,
        hasSeatLayout: venue.hasSeatLayout,
        totalCapacity: venue.hasSeatLayout && venue.layoutData ? generateVenueSeats(venue.layoutData as unknown as VenueLayoutData).length : 0,
        layoutData: venue.hasSeatLayout ? (venue.layoutData as unknown as VenueLayoutData) : null,
      };

      await tx.event.updateMany({
        where: { venueTemplateId: venue.id },
        data: {
          venueSnapshot: venueSnapshot as any,
          location: venue.name,
          ...(venue.hasSeatLayout ? {} : { seatingMode: "NONE" }),
        },
      });

      return venue;
    });

    await this.audit.logAction({
      actorId: staffId,
      actor: staffName,
      action: "venue.template.update",
      target: `VenueTemplate:${updated.id}`,
    });

    return updated;
  }

  async deleteTemplate(id: string, staffId: string, staffName = "Staff") {
    const existing = await this.prisma.venueTemplate.findUnique({
      where: { id },
      include: { _count: { select: { events: true } } },
    });
    if (!existing) {
      throw new NotFoundException(`Venue template not found: ${id}`);
    }

    if (existing._count.events > 0) {
      // Historical references exist: soft-deactivate instead of hard delete
      await this.prisma.venueTemplate.update({
        where: { id },
        data: { isActive: false },
      });
      return { message: "Venue template is referenced by events and has been deactivated." };
    }

    await this.prisma.venueTemplate.delete({ where: { id } });
    await this.audit.logAction({
      actorId: staffId,
      actor: staffName,
      action: "venue.template.delete",
      target: `VenueTemplate:${id}`,
    });
    return { message: "Venue template deleted successfully." };
  }

  async exportVenuesToExcel(columnsParam?: string): Promise<Buffer> {
    const venues = await this.prisma.venueTemplate.findMany({
      orderBy: { name: "asc" },
      include: {
        _count: {
          select: { events: true },
        },
      },
    });

    const columns = [
      { header: "Venue ID", key: "id", width: 26 },
      { header: "Venue Name", key: "name", width: 26 },
      { header: "Physical Capacity", key: "capacity", width: 18 },
      { header: "Partitions Count", key: "partitionCount", width: 16 },
      { header: "Rows Count", key: "rowCount", width: 14 },
      { header: "Has Seat Layout", key: "hasSeatLayout", width: 16 },
      { header: "Status", key: "status", width: 14 },
      { header: "Description", key: "description", width: 32 },
      { header: "Location / Notes", key: "notes", width: 30 },
      { header: "Associated Events", key: "eventCount", width: 18 },
      { header: "Created Date (UTC)", key: "createdAt", width: 20 },
    ];

    const rows = venues.map((v) => {
      let capacity = 0;
      let rowCount = 0;
      if (v.hasSeatLayout && v.layoutData) {
        try {
          const layout = v.layoutData as unknown as VenueLayoutData;
          const seats = generateVenueSeats(layout);
          capacity = seats.length;
          rowCount = layout.rowCount || 0;
        } catch {
          capacity = 0;
          rowCount = 0;
        }
      }

      return {
        id: v.id,
        name: v.name,
        capacity,
        partitionCount: v.partitionCount,
        rowCount,
        hasSeatLayout: v.hasSeatLayout ? "Yes" : "No",
        status: v.isActive ? "Active" : "Archived",
        description: v.description || "—",
        notes: v.notes || "—",
        eventCount: v._count.events,
        createdAt: v.createdAt ? v.createdAt.toISOString().slice(0, 19).replace("T", " ") : "",
      };
    });

    const { activeColumns } = filterAndValidateColumns(columns, columnsParam);
    const exporter = this.excelExportService || new ExcelExportService();
    return exporter.generateWorkbook({
      sheetName: "Venue Templates",
      columns: activeColumns,
      rows,
      textColumnKeys: ["id"],
    });
  }
}
