import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Res,
  UseGuards,
} from "@nestjs/common";
import { Response } from "express";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import { SessionAuthGuard } from "../../common/guards/session-auth.guard";
import { PermissionsGuard } from "../../common/guards/permissions.guard";
import { RequirePermission } from "../../common/decorators/require-permission.decorator";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { VenueTemplatesService } from "./venue-templates.service";
import {
  CreateVenueTemplateDto,
  PreviewVenueLayoutDto,
  UpdateVenueTemplateDto,
} from "./dto/venue-template.dto";

@ApiTags("Venue Templates")
@Controller("admin/venues")
@UseGuards(SessionAuthGuard, PermissionsGuard)
export class VenueTemplatesController {
  constructor(private readonly venueService: VenueTemplatesService) {}

  @Get()
  @RequirePermission("events.venues.view")
  @ApiOperation({ summary: "List venue templates" })
  async listTemplates(@Query("onlyActive") onlyActive?: string) {
    const data = await this.venueService.listTemplates(onlyActive === "true");
    return { data };
  }

  @Get("export")
  @RequirePermission("events.venues.view", "data.export")
  @ApiOperation({ summary: "Export venue templates list to Excel" })
  async exportVenues(@Res() res: Response, @Query("columns") columns?: string) {
    const buffer = await this.venueService.exportVenuesToExcel(columns);
    const filename = `venues_${new Date().toISOString().slice(0, 10)}.xlsx`;
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
    return res.end(buffer);
  }

  @Get(":id")
  @RequirePermission("events.venues.view")
  @ApiOperation({ summary: "Get venue template details" })
  async getTemplate(@Param("id") id: string) {
    const data = await this.venueService.getTemplateById(id);
    return { data };
  }

  @Post("preview")
  @RequirePermission("events.venues.view")
  @ApiOperation({ summary: "Preview venue layout and seat numbering" })
  async previewLayout(@Body() dto: PreviewVenueLayoutDto) {
    const data = await this.venueService.previewLayout(dto.layoutData);
    return { data };
  }

  @Post()
  @RequirePermission("events.venues.manage")
  @ApiOperation({ summary: "Create a new venue template" })
  async createTemplate(@Body() dto: CreateVenueTemplateDto, @CurrentUser() user: any) {
    const data = await this.venueService.createTemplate(dto, user?.id, user?.name);
    return { message: "Venue template created successfully.", data };
  }

  @Patch(":id")
  @RequirePermission("events.venues.manage")
  @ApiOperation({ summary: "Update an existing venue template" })
  async updateTemplate(
    @Param("id") id: string,
    @Body() dto: UpdateVenueTemplateDto,
    @CurrentUser() user: any,
  ) {
    const data = await this.venueService.updateTemplate(id, dto, user?.id, user?.name);
    return { message: "Venue template updated successfully.", data };
  }

  @Delete(":id")
  @RequirePermission("events.venues.manage")
  @ApiOperation({ summary: "Delete or deactivate a venue template" })
  async deleteTemplate(@Param("id") id: string, @CurrentUser() user: any) {
    const data = await this.venueService.deleteTemplate(id, user?.id, user?.name);
    return data;
  }
}
