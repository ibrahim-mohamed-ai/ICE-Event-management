import { Injectable, Optional } from "@nestjs/common";
import { Response } from "express";
import * as ExcelJS from "exceljs";
import { PrismaService } from "../database/prisma.service";
import { ExcelExportService, sanitizeExcelCell } from "../common/excel/excel-export.service";

@Injectable()
export class AuditService {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly excelExportService?: ExcelExportService,
  ) {}

  async logAction(data: {
    actorId?: string;
    actorNameSnapshot?: string;
    actor: string;
    action: string;
    target: string;
    targetId?: string;
    targetType?: string;
    metadata?: string;
    status?: "Success" | "Failed";
    ipAddress?: string;
  }) {
    return this.prisma.auditLog.create({
      data: {
        actorId: data.actorId || null,
        actorNameSnapshot: data.actorNameSnapshot || data.actor || null,
        actor: data.actor.slice(0, 191),
        action: data.action.slice(0, 191),
        target: data.target.slice(0, 191),
        metadata: data.metadata ? data.metadata.slice(0, 191) : null,
        status: data.status || "Success",
        ipAddress: data.ipAddress ? data.ipAddress.slice(0, 45) : null,
      },
    });
  }

  /** Maximum number of audit log rows that may be returned in a single request. */
  static readonly MAX_AUDIT_LIMIT = 500;

  async getAuditLogs(search?: string, limit = 50) {
    // Cap the caller-supplied limit to prevent full-table scans.  The default
    // for normal UI use is 50 rows; the hard ceiling is 500.
    const safeLimit = Math.min(
      AuditService.MAX_AUDIT_LIMIT,
      Math.max(1, Number.isFinite(Number(limit)) ? Number(limit) : 50),
    );

    const where: any = {};
    if (search) {
      where.OR = [
        { actor: { contains: search } },
        { action: { contains: search } },
        { target: { contains: search } },
      ];
    }

    const logs = await this.prisma.auditLog.findMany({
      where,
      take: safeLimit,
      orderBy: { timestamp: "desc" },
    });

    return logs.map((l) => ({
      id: l.id,
      timestamp: l.timestamp.toISOString(),
      actor: l.actor,
      action: l.action,
      target: l.target,
      metadata: l.metadata || "—",
      status: l.status,
    }));
  }

  async streamAuditLogsToResponse(res: Response, search?: string, columnsParam?: string): Promise<void> {
    const where: any = {};
    if (search) {
      where.OR = [
        { actor: { contains: search } },
        { action: { contains: search } },
        { target: { contains: search } },
      ];
    }

    const columns = [
      { header: "Log ID", key: "id", width: 26 },
      { header: "Timestamp (UTC)", key: "timestamp", width: 20 },
      { header: "Actor", key: "actor", width: 20 },
      { header: "Actor ID", key: "actorId", width: 24 },
      { header: "Action", key: "action", width: 22 },
      { header: "Target", key: "target", width: 26 },
      { header: "Status", key: "status", width: 14 },
      { header: "IP Address", key: "ipAddress", width: 18 },
      { header: "Metadata", key: "metadata", width: 36 },
    ];

    const workbook = new ExcelJS.stream.xlsx.WorkbookWriter({
      stream: res,
      useStyles: true,
      useSharedStrings: true,
    });

    const worksheet = workbook.addWorksheet("Audit Logs", {
      views: [{ state: "frozen", ySplit: 1 }],
    });

    let activeColumns = columns;
    if (columnsParam) {
      const set = new Set(columnsParam.split(",").map((k) => k.trim().toLowerCase()));
      activeColumns = columns.filter((c) => set.has(c.key.toLowerCase()));
      if (activeColumns.length === 0) activeColumns = columns;
    }

    worksheet.columns = activeColumns.map((col) => ({
      header: col.header,
      key: col.key,
      width: col.width,
    }));

    const headerRow = worksheet.getRow(1);
    headerRow.font = { bold: true, color: { argb: "FFFFFFFF" }, size: 11 };
    headerRow.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FF2563EB" },
    };
    headerRow.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
    headerRow.height = 26;
    headerRow.commit();

    const CHUNK_SIZE = 2000;
    let skip = 0;
    let hasMore = true;

    while (hasMore) {
      const chunk = await this.prisma.auditLog.findMany({
        where,
        skip,
        take: CHUNK_SIZE,
        orderBy: { timestamp: "desc" },
      });

      for (const l of chunk) {
        const row = worksheet.addRow({
          id: sanitizeExcelCell(l.id),
          timestamp: sanitizeExcelCell(l.timestamp ? l.timestamp.toISOString().slice(0, 19).replace("T", " ") : ""),
          actor: sanitizeExcelCell(l.actor),
          actorId: sanitizeExcelCell(l.actorId || ""),
          action: sanitizeExcelCell(l.action),
          target: sanitizeExcelCell(l.target),
          status: sanitizeExcelCell(l.status),
          ipAddress: sanitizeExcelCell(l.ipAddress || ""),
          metadata: sanitizeExcelCell(l.metadata || ""),
        });
        row.alignment = { vertical: "middle" };
        row.height = 20;
        row.commit();
      }

      if (chunk.length < CHUNK_SIZE) {
        hasMore = false;
      } else {
        skip += CHUNK_SIZE;
      }
    }

    worksheet.commit();
    await workbook.commit();
  }

  async exportAuditLogsToExcel(search?: string): Promise<Buffer> {
    const where: any = {};
    if (search) {
      where.OR = [
        { actor: { contains: search } },
        { action: { contains: search } },
        { target: { contains: search } },
      ];
    }

    const CHUNK_SIZE = 2000;
    const allLogs: any[] = [];
    let skip = 0;
    let hasMore = true;

    while (hasMore) {
      const chunk = await this.prisma.auditLog.findMany({
        where,
        skip,
        take: CHUNK_SIZE,
        orderBy: { timestamp: "desc" },
      });
      allLogs.push(...chunk);
      if (chunk.length < CHUNK_SIZE) {
        hasMore = false;
      } else {
        skip += CHUNK_SIZE;
      }
    }

    const rows = allLogs.map((l) => ({
      id: l.id,
      timestamp: l.timestamp ? l.timestamp.toISOString().slice(0, 19).replace("T", " ") : "",
      actor: l.actor,
      actorId: l.actorId || "",
      action: l.action,
      target: l.target,
      status: l.status,
      ipAddress: l.ipAddress || "",
      metadata: l.metadata || "",
    }));

    const columns = [
      { header: "Log ID", key: "id", width: 26 },
      { header: "Timestamp (UTC)", key: "timestamp", width: 20 },
      { header: "Actor", key: "actor", width: 20 },
      { header: "Actor ID", key: "actorId", width: 24 },
      { header: "Action", key: "action", width: 22 },
      { header: "Target", key: "target", width: 26 },
      { header: "Status", key: "status", width: 14 },
      { header: "IP Address", key: "ipAddress", width: 18 },
      { header: "Metadata", key: "metadata", width: 36 },
    ];

    const exporter = this.excelExportService || new ExcelExportService();
    return exporter.generateWorkbook({
      sheetName: "Audit Logs",
      columns,
      rows,
      textColumnKeys: ["id", "actorId", "ipAddress"],
    });
  }
}

