import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const admin = readFileSync(new URL("../../src/dashboard/components/admin.jsx", import.meta.url), "utf8");
const navLib = readFileSync(new URL("../../src/dashboard/lib/brand-admin-nav.js", import.meta.url), "utf8");
const html = readFileSync(new URL("../../src/dashboard/admin.html", import.meta.url), "utf8");

describe("Logged-in admin shell navigation", () => {
  it("wires brand console nav builder and channel toggle", () => {
    expect(admin).toContain("brandNav().buildBrandAdminNavGroups");
    expect(admin).toContain("function ChannelToggle");
    expect(navLib).toContain('label: "Settings"');
    expect(admin).not.toContain('label: "Accounts"');
    expect(html).toContain("lib/brand-admin-nav.js");
  });

  it("omits descriptive subtitles from the main and settings sidebars", () => {
    for (const subtitle of ["Business Input", "Data Foundation", "Experience Layer", "Data Output", "System Setup"]) {
      expect(navLib).not.toContain(subtitle);
      expect(admin).not.toContain(subtitle);
    }
    expect(admin).not.toContain("group.purpose");
    expect(admin).not.toContain('className="admin-sidebar-sub"');
  });

  it("does not route brands to /console", () => {
    expect(admin).not.toContain("/console");
    expect(html).not.toContain("/console");
  });
});