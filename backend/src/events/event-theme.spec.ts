import { BadRequestException } from "@nestjs/common";
import {
  DEFAULT_EVENT_THEME_CONFIG,
  normalizeEventThemeConfig,
  readEventThemeConfig,
  wrapEventEmailHtml,
} from "./event-theme";

describe("event-theme helpers", () => {
  it("normalizes an event-specific theme while filling omitted settings from defaults", () => {
    const theme = normalizeEventThemeConfig({
      themeName: "Robotics Summit",
      primaryColor: "#123ABC",
      formLayout: "split",
    });

    expect(theme.themeName).toBe("Robotics Summit");
    expect(theme.primaryColor).toBe("#123abc");
    expect(theme.formLayout).toBe("split");
    expect(theme.emailBannerUrl).toBeNull();
    expect(theme.buttonStyle).toBe(DEFAULT_EVENT_THEME_CONFIG.buttonStyle);
  });

  it("merges partial edits with the existing event theme instead of resetting other fields", () => {
    const current = normalizeEventThemeConfig({
      themeName: "Research Night",
      primaryColor: "#334455",
      logoUrl: "/api/v1/events/theme-assets/00000000-0000-4000-8000-000000000001.png",
    });
    const updated = normalizeEventThemeConfig({ accentColor: "#abcdef" }, current);

    expect(updated.themeName).toBe("Research Night");
    expect(updated.primaryColor).toBe("#334455");
    expect(updated.logoUrl).toBe(current.logoUrl);
    expect(updated.accentColor).toBe("#abcdef");
  });

  it("rejects unsafe or unsupported image URLs and visual options", () => {
    expect(() => normalizeEventThemeConfig({ logoUrl: "javascript:alert(1)" })).toThrow(BadRequestException);
    expect(() => normalizeEventThemeConfig({ backgroundImageUrl: "//evil.example/image.png" })).toThrow(BadRequestException);
    expect(() => normalizeEventThemeConfig({ formLayout: "freeform" })).toThrow(BadRequestException);
  });

  it("falls back to safe defaults for malformed legacy theme JSON", () => {
    expect(readEventThemeConfig({ primaryColor: "not-a-color" })).toEqual(DEFAULT_EVENT_THEME_CONFIG);
    expect(readEventThemeConfig(null)).toEqual(DEFAULT_EVENT_THEME_CONFIG);
  });

  it("wraps event emails with the event theme, resolving uploaded relative images to the configured public origin", () => {
    const previousFrontendUrl = process.env.FRONTEND_URL;
    process.env.FRONTEND_URL = "https://community.example.test";
    try {
      const html = wrapEventEmailHtml("<p>Registration details</p>", {
        title: "Robotics Summit",
        themeConfig: {
          ...DEFAULT_EVENT_THEME_CONFIG,
          themeName: "Robotics Night",
          primaryColor: "#123456",
          accentColor: "#654321",
          logoUrl: "/api/v1/events/theme-assets/00000000-0000-4000-8000-000000000001.png",
          emailBannerUrl: "/api/v1/events/theme-assets/00000000-0000-4000-8000-000000000002.webp",
          fontFamily: "serif",
          borderRadius: "sharp",
        },
      });

      expect(html).toContain("https://community.example.test/api/v1/events/theme-assets/00000000-0000-4000-8000-000000000001.png");
      expect(html).toContain("https://community.example.test/api/v1/events/theme-assets/00000000-0000-4000-8000-000000000002.webp");
      expect(html).toContain("background-color:#f1f5f9");
      expect(html).toContain("font-family:Georgia, 'Times New Roman', serif");
      expect(html).toContain("border-radius:4px");
      expect(html).toContain("Registration details");
    } finally {
      if (previousFrontendUrl === undefined) delete process.env.FRONTEND_URL;
      else process.env.FRONTEND_URL = previousFrontendUrl;
    }
  });
});
