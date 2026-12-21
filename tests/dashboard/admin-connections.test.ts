import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { openCoupons } from "../../src/brand-console/admin-coupons.js";
import {
  connectTokiKey,
  disconnectTokiConnection,
  openConnections,
  resetConnectionProbes,
  setConnectionProbes,
} from "../../src/brand-console/admin-connections.js";
import { createWorkspace } from "../../src/brand-console/workflows.js";
import { pathForAdminSection, parseAdminSectionPath } from "../../src/dashboard/lib/brand-admin-nav.js";

const page = readFileSync(new URL("../../src/dashboard/components/brand-connections.jsx", import.meta.url), "utf8");
const admin = readFileSync(new URL("../../src/dashboard/components/admin.jsx", import.meta.url), "utf8");
const icons = readFileSync(new URL("../../src/dashboard/components/shared.jsx", import.meta.url), "utf8");
const html = readFileSync(new URL("../../src/dashboard/admin.html", import.meta.url), "utf8");
const index = readFileSync(new URL("../../src/index.ts", import.meta.url), "utf8");
const domain = readFileSync(new URL("../../src/brand-console/admin-connections.ts", import.meta.url), "utf8");
const api = readFileSync(new URL("../../src/api/admin-connections.ts", import.meta.url), "utf8");

afterEach(() => {
  resetConnectionProbes();
});

describe("Admin connections", () => {
  it("shows only Shopify, Klaviyo, and Toki", () => {
    const view = openConnections(createWorkspace());

    expect(view.toki).toEqual({ connected: false, error: null });
    expect(view.shopify.manageHref).toBe("/brand-config?section=shopify");
    expect(view.klaviyo.manageHref).toBe("/brand-config?section=klaviyo");
    expect(Object.keys(view).sort()).toEqual(["klaviyo","shopify","toki"]);
    expect(view).not.toHaveProperty("apiKey");
    expect(view).not.toHaveProperty("token");
  });

  it("connects Toki only after a successful probe", async () => {
    const workspace = createWorkspace();
    setConnectionProbes({
      toki: async () => ({ ok: true }),
    });

    const toki = await connectTokiKey(workspace, "toki-live-key", "hommio");

    expect(toki.toki).toEqual({ connected: true, error: null });
    expect(workspace.console.tokiConnected).toBe(true);
    expect(Object.keys(toki).sort()).toEqual(["klaviyo","shopify","toki"]);
    expect(JSON.stringify(toki)).not.toContain("toki-live-key");

    const coupons = openCoupons(workspace, "dtc");
    expect(coupons.tokiConnected).toBe(true);
    expect(coupons.pointsSettings).toBe(false);
    expect(coupons.source).toBe("toki");
    expect(coupons.coupons[0]).toMatchObject({ pointsEditable: false, source: "toki" });
  });

  it("keeps Toki disconnected when the probe rejects the key", async () => {
    const workspace = createWorkspace();
    let tokiCalls = 0;
    setConnectionProbes({
      toki: async () => {
        tokiCalls += 1;
        return { ok: false, error: "Unauthorized" };
      },
    });

    const blank = await connectTokiKey(workspace, "  ");
    expect(blank.toki.connected).toBe(false);
    expect(blank.toki.error).toMatch(/API key/i);
    expect(tokiCalls).toBe(0);

    const toki = await connectTokiKey(workspace, "bad-toki-key");

    expect(toki.toki.connected).toBe(false);
    expect(toki.toki.error).toBe("Unauthorized");
    expect(workspace.console.tokiConnected).toBe(false);
    expect(JSON.stringify(toki)).not.toContain("bad-toki-key");
  });

  it("clears Toki when the brand disconnects", async () => {
    const workspace = createWorkspace();
    setConnectionProbes({
      toki: async () => ({ ok: true }),
    });
    await connectTokiKey(workspace, "toki-live-key");

    const toki = disconnectTokiConnection(workspace);
    expect(toki.toki).toEqual({ connected: false, error: null });
    expect(workspace.console.tokiConnected).toBe(false);
    expect(openCoupons(workspace, "dtc").tokiConnected).toBe(false);
    expect(openCoupons(workspace, "dtc").pointsSettings).toBe(true);
  });

  it("keeps connection actions separate from subscription management", () => {
    expect(domain).not.toMatch(/subscription/i);
    expect(api).not.toMatch(/cancel-subscription|cancelSubscription/);
    expect(page).not.toMatch(/Cancel subscription|Subscription Portal Link/i);
  });

  it("shows the Connections page without replacing Shopify or Klaviyo settings", () => {
    expect(pathForAdminSection("settings-connections")).toBe("/brand-config?section=settings-connections");
    expect(pathForAdminSection("shopify")).toBe("/brand-config?section=shopify");
    expect(pathForAdminSection("klaviyo")).toBe("/brand-config?section=klaviyo");
    expect(pathForAdminSection("toki")).toBe("/brand-config?section=toki");
    expect(parseAdminSectionPath("/brand-config", new URLSearchParams("section=toki"))).toBe("toki");
    expect(page).toContain('data-connection="shopify"');
    expect(page).toContain('data-connection="klaviyo"');
    expect(page).toContain('data-connection="toki"');
    expect(page).toContain("/brand-config?section=toki");
    expect(page).toContain("data-toki-api-key");
    expect(page).toContain("data-disconnect-toki");
    expect(page).toContain("/brand-config?section=shopify");
    expect(page).toContain("/brand-config?section=klaviyo");
    expect(admin).toContain('subItem(TOKI_SECTION.id, "Toki"');
    expect(admin).toContain('channel !== "amazon"');
    expect(admin).toContain('channel === "amazon" && subItem(AMAZON_CONNECTION_SECTION.id, "Amazon"');
    expect(page).toContain('if (channel === "amazon")');
    const amazonBranch = page.slice(page.indexOf('if (channel === "amazon") {'), page.indexOf('if (section === "toki")'));
    expect(amazonBranch).toContain('data-connection="amazon"');
    expect(amazonBranch).not.toContain('data-connection="shopify"');
    expect(amazonBranch).not.toContain('data-connection="klaviyo"');
    expect(amazonBranch).not.toContain('data-connection="toki"');
    expect(admin).toContain("<I.toki");
    expect(icons).toContain("assets/toki-icon.svg");
    expect(admin).toContain("resolvedSection === TOKI_SECTION.id");
    expect(page).toContain("Not connected");
    expect(admin).toContain("<BrandConnectionsPage");
    expect(admin).toContain("<BrandConfigPage section={resolvedSection}");
    expect(admin).not.toContain("SETTINGS_CONNECTIONS_SECTION.id ? SHOPIFY_SECTION.id");
    expect(html).toContain("components/brand-connections.jsx");
    expect(index).toContain("handleAdminConnectionsApi");
    expect(index).toContain('"/api/admin/connections"');
    expect(domain).toContain("connectToki");
    expect(domain).toContain("probeToki");
  });
});
