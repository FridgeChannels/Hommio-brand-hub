import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { connectToki } from "../../src/hommio/brand-console.js";
import {
  createWorkspace,
  enableBrandAction,
  membership,
  pointsPage,
  setGlobalAction,
  setMembershipMount,
} from "../../src/brand-console/workflows.js";
import {
  configureBrandAction,
  membershipAdminView,
  pointsAdminView,
  recordCardAction,
} from "../../src/brand-console/admin-rewards.js";

const pointsPageSource = readFileSync(new URL("../../src/dashboard/components/brand-points.jsx", import.meta.url), "utf8");
const membershipPageSource = readFileSync(new URL("../../src/dashboard/components/brand-membership.jsx", import.meta.url), "utf8");

describe("Admin Actions", () => {
  it("lists Hommio's actions turned off, and hides one Hommio disables", () => {
    const workspace = createWorkspace();
    const view = pointsAdminView(workspace, "dtc");
    expect(view!.actions.map((action) => action.key)).toEqual(
      expect.arrayContaining(["open_card", "complete_survey", "add_shopping_item", "click_recommended_product", "claim_coupon"]),
    );
    expect(view!.actions.every((action) => action.enabled === false)).toBe(true);
    expect(view!.actions.find((action) => action.key === "open_card")?.outcome).toMatch(/opens this card/i);

    setGlobalAction(workspace, "claim_coupon", false);
    expect(pointsAdminView(workspace, "dtc")!.actions.map((action) => action.key)).not.toContain("claim_coupon");
    expect(() => enableBrandAction(workspace, "custom_action")).toThrow("品牌不能使用动作库之外的动作");
    expect(() => configureBrandAction(workspace, "custom_action", { points: 5, maxPoints: 5 })).toThrow("品牌不能使用动作库之外的动作");
  });

  it("stops awarding once one card reaches the point maximum", () => {
    const workspace = createWorkspace();
    configureBrandAction(workspace, "open_card", { points: 10, maxPoints: 10 });
    recordCardAction(workspace, "SN-A1", "open_card");
    recordCardAction(workspace, "SN-A1", "open_card");
    expect(workspace.console.balances["SN-A1"]).toBe(10);
    expect(pointsAdminView(workspace, "dtc")!.actions.find((action) => action.key === "open_card")).toMatchObject({
      enabled: true,
      points: 10,
      maxPoints: 10,
      tiers: [],
    });
  });

  it("keeps the reward editable after Toki is connected and still reports the action", () => {
    const workspace = createWorkspace();
    configureBrandAction(workspace, "open_card", { points: 10, maxPoints: 10 });
    recordCardAction(workspace, "SN-A1", "open_card");
    connectToki(workspace.console);
    expect(() => configureBrandAction(workspace, "open_card", { points: 15, maxPoints: 30 })).not.toThrow();
    recordCardAction(workspace, "SN-A1", "open_card");
    expect(workspace.console.reports).toEqual([{ sn: "SN-A1", actionKey: "open_card" }]);
    expect(workspace.console.balances["SN-A1"]).toBe(10);
    expect(pointsAdminView(workspace, "dtc")!.pointsEditable).toBe(true);
  });

  it("gives a membership tier its own points only after Shopify and Toki are both connected", () => {
    const workspace = createWorkspace();
    expect(pointsAdminView(workspace, "dtc")?.membershipTier).toBe(false);
    expect(() => configureBrandAction(workspace, "open_card", {
      points: 10,
      maxPoints: 10,
      tiers: [{ tier: "Gold", points: 20, maxPoints: 40 }],
    })).toThrow(/Shopify/i);
    workspace.shopifyConnected = true;
    connectToki(workspace.console);
    configureBrandAction(workspace, "open_card", {
      points: 10,
      maxPoints: 10,
      tiers: [{ tier: "Gold", points: 20, maxPoints: 40 }],
    });
    workspace.console.tokiConnected = false;
    workspace.facts["SN-A1"] = { membership_tier: "Gold" };
    recordCardAction(workspace, "SN-A1", "open_card");
    expect(workspace.console.balances["SN-A1"]).toBe(20);
    expect(pointsPageSource).toContain("data-action-toggle");
    expect(pointsPageSource).toContain("Most one card can earn");
    expect(pointsPageSource).toContain("Add a tier");
    expect(pointsPageSource).not.toContain("Hommio action library");
    expect(pointsPageSource).not.toContain("Needs setup");
  });

  it("has no actions page on Amazon", () => {
    const workspace = createWorkspace();
    expect(pointsPage(workspace, "amazon")).toBeNull();
    expect(pointsAdminView(workspace, "amazon")).toBeNull();
    expect(pointsPageSource).toContain("Actions are not available for Amazon");
  });
});

describe("Admin Membership", () => {
  it("keeps Shopify login only when Toki is not connected", () => {
    const workspace = createWorkspace();
    expect(workspace.console.tokiConnected).toBe(false);
    expect(membership(workspace, "dtc")).toEqual({ shopifyLogin: true, tier: null, consumer: null });
    expect(membershipAdminView(workspace, "dtc")).toEqual({
      channel: "dtc",
      shopifyLogin: true,
      source: null,
      tier: null,
      badges: [],
      consumer: null,
    });
    expect(membershipPageSource).toContain("window.BrandMembershipPage");
    expect(membershipPageSource).toContain("Connect Toki before configuring membership");
    expect(membershipPageSource).toContain("data-membership-connect=\"toki\"");
    expect(membershipPageSource).toContain("/brand-config?section=settings-connections");
    expect(membershipPageSource).toContain("sign in with Shopify");
    expect(membershipPageSource).not.toMatch(/Gold|Silver|Bronze|Platinum|VIP/);
  });

  it("returns the Toki wallet mount for the consumer card and does not invent Hommio badges", () => {
    const workspace = createWorkspace();
    connectToki(workspace.console);
    expect(membership(workspace, "dtc")).toEqual({
      source: "toki",
      tier: null,
      consumer: {
        shopDomain: null,
        designId: null,
        rootId: "toki-shopify-integration-embed-wallet-v2-root",
        settingsId: "toki-shopify-integration-embed-wallet-v2-settings",
        configUrl: "https://api.buildwithtoki.com/integrations/shopify/config",
        configHeader: "x-shopify-shop-domain",
      },
    });
    setMembershipMount(workspace, {
      shopDomain: "brand.myshopify.com",
      designId: "dc20a630-d11d-4df7-9c1d-677f83ea9ca4",
    });
    expect(membership(workspace, "dtc").consumer).toMatchObject({
      shopDomain: "brand.myshopify.com",
      designId: "dc20a630-d11d-4df7-9c1d-677f83ea9ca4",
    });
    expect(() => setMembershipMount(workspace, { shopDomain: "https://brand.example", designId: null })).toThrow(/myshopify/i);
    const disconnected = createWorkspace();
    expect(() => setMembershipMount(disconnected, { shopDomain: "brand.myshopify.com", designId: null })).toThrow(/Toki/i);
    expect(membershipAdminView(workspace, "dtc").consumer?.rootId).toBe("toki-shopify-integration-embed-wallet-v2-root");
    expect(membershipPageSource).toContain("data-membership-shop");
    expect(membershipPageSource).toContain("data-membership-design");
    expect(membershipPageSource).toContain("toki-shopify-integration-embed-wallet-v2-root");
    expect(membershipPageSource).toContain("https://api.buildwithtoki.com/integrations/shopify/config");
    expect(membershipPageSource).not.toMatch(/Gold|Silver|Bronze|Platinum|VIP/);
  });

  it("has no membership page on Amazon", () => {
    const workspace = createWorkspace();
    expect(membership(workspace, "amazon")).toBeNull();
    expect(membershipAdminView(workspace, "amazon")).toBeNull();
    expect(membershipPageSource).toContain("Membership is not available for Amazon");
  });
});
