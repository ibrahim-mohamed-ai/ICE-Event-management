import { Controller, Get } from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import { SettingsService } from "./settings.service";
import { Public } from "../common/decorators/public.decorator";

@ApiTags("Public Settings")
@Controller("settings")
export class PublicSettingsController {
  constructor(private readonly settingsService: SettingsService) {}

  @Public()
  @Get("public/theme")
  @ApiOperation({ summary: "Get sanitized public theme configuration" })
  async getPublicTheme() {
    const data = await this.settingsService.getPublicThemeConfig();
    return { data };
  }

  @Public()
  @Get("theme-config")
  @ApiOperation({ summary: "Get sanitized public theme configuration" })
  async getThemeConfig() {
    const data = await this.settingsService.getPublicThemeConfig();
    return { data };
  }
}
