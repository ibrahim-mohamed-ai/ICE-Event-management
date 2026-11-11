import { Controller, Get, Query, Res } from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import { Response } from "express";
import { AuditService } from "./audit.service";
import { RequirePermission } from "../common/decorators/require-permission.decorator";

@ApiTags("Audit Logs")
@Controller("admin/audit-logs")
export class AuditController {
  constructor(private readonly auditService: AuditService) {}

  @Get("export")
  @RequirePermission("audit.view", "data.export")
  @ApiOperation({ summary: "Export administrative audit logs to Excel" })
  async exportAuditLogs(
    @Res() res: Response,
    @Query("search") search?: string,
    @Query("columns") columns?: string,
  ) {
    const filename = `audit_logs_${new Date().toISOString().slice(0, 10)}.xlsx`;
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
    return this.auditService.streamAuditLogsToResponse(res, search, columns);
  }

  @Get()
  @RequirePermission("audit.view")
  @ApiOperation({ summary: "Get administrative audit logs" })
  async getAuditLogs(
    @Query("search") search?: string,
    @Query("limit") limit?: number,
  ) {
    const data = await this.auditService.getAuditLogs(search, limit ? Number(limit) : 50);
    return { data };
  }
}
