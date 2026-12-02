import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const admin = readFileSync(new URL("../../src/dashboard/components/admin.jsx", import.meta.url), "utf8");
const navLib = readFileSync(new URL("../../src/dashboard/lib/brand-admin-nav.js", import.meta.url), "utf8");
const html = readFileSync(new URL("../../src/dashboard/admin.html", import.meta.url), "utf8");

describe("Logged-in admin shell navigation", () => {
  it("wires brand console nav builder and channel toggle", () => {
    expect(admin).toContain("brandNav().buildBrandAdminNavGroups");
    expect(admin).toContain("function ChannelToggle");
    expect(navLib).toContain("Inserts Management");
    expect(admin).not.toContain('label: "Accounts"');
    expect(html).toContain("lib/brand-admin-nav.js");
  });

  it("does not route brands to /console", () => {
    expect(admin).not.toContain("/console");
    expect(html).not.toContain("/console");
  });
});