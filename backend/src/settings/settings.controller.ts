import { Body, Controller, Get, Param, Patch, Post } from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import { SettingsService } from "./settings.service";
import { RequirePermission } from "../common/decorators/require-permission.decorator";
import { CurrentUser } from "../common/decorators/current-user.decorator";
import { Public } from "../common/decorators/public.decorator";
import { UpdateScoringRulesDto, PreviewScoringDto } from "./dto/scoring-rules.dto";

@ApiTags("Platform Settings")
@Controller("admin/settings")
export class SettingsController {
  constructor(private readonly settingsService: SettingsService) {}

  @Public()
  @Get("public/theme")
  @ApiOperation({ summary: "Get public theme settings" })
  async getPublicTheme() {
    const data = await this.settingsService.getPublicThemeConfig();
    return { data };
  }

  @Get("scoring")
  @RequirePermission("settings.manage")
  @ApiOperation({ summary: "Get active sheet and contest scoring rules" })
  async getScoringRules() {
    const data = await this.settingsService.getScoringRules();
    return { data };
  }

  @Patch("scoring")
  @RequirePermission("settings.manage")
  @ApiOperation({ summary: "Update sheet and/or contest scoring rules" })
  async updateScoringRules(
    @Body() dto: UpdateScoringRulesDto,
    @CurrentUser() user: any,
  ) {
    const data = await this.settingsService.updateScoringRules(dto, user?.name, user?.id);
    return { message: "Scoring rules updated successfully.", data };
  }

  @Post("scoring/preview")
  @RequirePermission("settings.manage")
  @ApiOperation({ summary: "Preview calculated points for sample values" })
  async previewScoring(@Body() dto: PreviewScoringDto) {
    const data = this.settingsService.previewScoring(dto);
    return { data };
  }

  @Get()
  @RequirePermission("settings.manage")
  @ApiOperation({ summary: "Get platform settings" })
  async getSettings() {
    const data = await this.settingsService.getSettings();
    return { data };
  }

  @Patch(":key")
  @RequirePermission("settings.manage")
  @ApiOperation({ summary: "Update platform setting by key" })
  async updateSetting(
    @Param("key") key: string,
    @Body("value") value: any,
    @CurrentUser() user: any,
  ) {
    const data = await this.settingsService.updateSetting(key, value, user?.name, user?.id);
    return { message: "Setting updated successfully.", data };
  }
}
