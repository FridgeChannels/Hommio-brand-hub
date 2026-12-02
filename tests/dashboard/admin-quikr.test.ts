import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { saveCampaign } from "../../src/brand-console/admin-campaigns.js";
import {
  addBrandLink,
  createAdminQuikr,
  matchQuikrIntent,
  openQuikr,
  refreshProducts,
} from "../../src/brand-console/admin-quikr.js";

const page = readFileSync(new URL("../../src/dashboard/components/brand-quikr.jsx", import.meta.url), "utf8");
const admin = readFileSync(new URL("../../src/dashboard/components/admin.jsx", import.meta.url), "utf8");
const html = readFileSync(new URL("../../src/dashboard/admin.html", import.meta.url), "utf8");
const nav = readFileSync(new URL("../../src/dashboard/lib/brand-admin-nav.js", import.meta.url), "utf8");
const routeSource = readFileSync(new URL("../../src/index.ts", import.meta.url), "utf8");
const domainSource = readFileSync(new URL("../../src/brand-console/admin-quikr.ts", import.meta.url), "utf8");
const apiSource = readFileSync(new URL("../../src/api/admin-quikr.ts", import.meta.url), "utf8");

const STRAWBERRY_URL = "https://brand.example/products/strawberry-bar";

describe("Quikr brand links", () => {
  it("keeps an unsubscribe link and a delivery frequency link in the maintainable list", () => {
    const { workspace } = createAdminQuikr();

    addBrandLink(workspace, {
      channel: "dtc",
      purpose: "unsubscribe",
      title: "Unsubscribe",
      url: "https://brand.example/account/unsubscribe",
    });
    const listed = addBrandLink(workspace, {
      channel: "dtc",
      purpose: "delivery frequency",
      title: "Delivery frequency",
      url: "https://brand.example/account/frequency",
    });

    expect(listed.map((link) => link.title)).toEqual(
      expect.arrayContaining(["Unsubscribe", "Delivery frequency"]),
    );
    expect(listed.every((link) => link.maintainable)).toBe(true);

    const screen = openQuikr(workspace, "dtc");
    expect(screen.documentEditable).toBe(false);
    expect(screen.links.map((link) => link.title)).toEqual(
      expect.arrayContaining(["Unsubscribe", "Delivery frequency"]),
    );
    expect(screen.links.every((link) => link.maintainable)).toBe(true);
    expect(openQuikr(workspace, "amazon").links.map((link) => link.title)).not.toContain("Delivery frequency");
  });
});

describe("Quikr product catalog", () => {
  it("matches Amazon products by classification without Shopify tags", () => {
    const { workspace } = createAdminQuikr();
    refreshProducts(workspace, "amazon", [
      {
        id: "amz-b0strawberry",
        title: "Strawberry bar",
        asin: "B0STRAWBERRY",
        brand: "Brand",
        productTypes: ["GROCERY"],
        classifications: ["Snack Bars", "Fruit"],
        url: "https://www.amazon.com/dp/B0STRAWBERRY",
      },
    ]);
    const screen = openQuikr(workspace, "amazon");
    expect(screen.products[0]).toMatchObject({
      tags: [],
      classifications: ["Snack Bars", "Fruit"],
    });
    const byClass = matchQuikrIntent(workspace, { channel: "amazon", text: "fruit snack", sn: "SN-A1" });
    expect(byClass.candidates.some((item) => item.source === "product" && item.title === "Strawberry bar")).toBe(true);
  });

  it("offers the strawberry product after a catalog refresh and no address outside the library", () => {
    const { workspace } = createAdminQuikr();
    refreshProducts(workspace, "dtc", []);
    const before = matchQuikrIntent(workspace, { channel: "dtc", text: "strawberry", sn: "SN-A1" });
    expect(before.candidates.filter((item) => item.source === "product")).toEqual([]);
    expect(before.autoNavigate).toBe(false);

    refreshProducts(workspace, "dtc", [
      {
        id: "p-strawberry",
        title: "Strawberry bar",
        tags: ["strawberry"],
        productType: "Bars",
        url: STRAWBERRY_URL,
      },
    ]);
    const screen = openQuikr(workspace, "dtc");
    expect(screen.products.map((product) => product.title)).toContain("Strawberry bar");
    expect(screen.products.find((product) => product.id === "p-strawberry")).toMatchObject({
      tags: ["strawberry"],
      productType: "Bars",
      matchTerms: expect.arrayContaining(["strawberry bar", "strawberry", "bars"]),
    });
    expect(screen.document).not.toMatch(/https?:\/\//);

    const result = matchQuikrIntent(workspace, {
      channel: "dtc",
      text: "strawberry",
      sn: "SN-A1",
      adminToken: "admin-token-must-not-leave-the-library",
    });
    expect(result.autoNavigate).toBe(false);
    expect(result.cancelApiCalled).toBe(false);
    expect(result.candidates).toContainEqual({
      title: "Strawberry bar",
      url: `${STRAWBERRY_URL}?utm_source=hommio`,
      source: "product",
    });

    const library = new Set([
      ...screen.links.map((link) => link.url),
      `${STRAWBERRY_URL}?utm_source=hommio`,
    ]);
    expect(result.candidates.length).toBeGreaterThan(0);
    for (const candidate of result.candidates) {
      expect(candidate.url).not.toMatch(/evil|google\.com|out-of-library/i);
      if (/^https?:/i.test(candidate.url)) expect(library.has(candidate.url)).toBe(true);
    }
    expect(workspace.cancelledSubscriptions).toEqual([]);
  });
});

describe("Quikr unsubscribe without cancelling", () => {
  it("returns the brand unsubscribe link when Recharge is not connected and cancels nothing", () => {
    const { workspace } = createAdminQuikr();
    expect(workspace.recharge.connected).toBe(false);

    const result = matchQuikrIntent(workspace, {
      channel: "dtc",
      text: "unsubscribe",
      sn: "SN-A1",
      adminToken: "recharge-admin-token",
      recharge: { connected: false, customerLoggedIn: false, customerScope: false },
    });

    expect(result.autoNavigate).toBe(false);
    expect(result.cancelApiCalled).toBe(false);
    expect(result.candidates.some((item) => item.source === "link" && item.url === "https://brand.example/unsubscribe")).toBe(true);
    expect(result.candidates.some((item) => item.source === "recharge")).toBe(false);
    expect(result.candidates.some((item) => item.url.includes("recharge"))).toBe(false);
    expect(workspace.cancelledSubscriptions).toEqual([]);
    expect(workspace.recharge.customerLoggedIn).toBe(false);
  });

  it("does not call a cancel API when Recharge is connected but the customer is logged out", () => {
    const { workspace } = createAdminQuikr();
    const links = new Set(openQuikr(workspace, "dtc").links.map((link) => link.url));

    const result = matchQuikrIntent(workspace, {
      channel: "dtc",
      text: "unsubscribe",
      sn: "SN-A1",
      adminToken: "recharge-admin-token",
      recharge: { connected: true, customerLoggedIn: false, customerScope: true },
    });

    expect(result.autoNavigate).toBe(false);
    expect(result.cancelApiCalled).toBe(false);
    expect(result.candidates.length).toBeGreaterThan(0);
    expect(result.candidates.every((item) => links.has(item.url))).toBe(true);
    expect(result.candidates.some((item) => item.url === "https://brand.example/unsubscribe")).toBe(true);
    expect(result.candidates.some((item) => item.source === "recharge" || item.url.includes("recharge"))).toBe(false);
    expect(workspace.cancelledSubscriptions).toEqual([]);
    expect(workspace.recharge.connected).toBe(false);
    expect(workspace.recharge.customerLoggedIn).toBe(false);
  });

  it("keeps the brand unsubscribe link when a Recharge portal would previously have been added", () => {
    const { workspace } = createAdminQuikr();
    const ready = matchQuikrIntent(workspace, {
      channel: "dtc",
      text: "unsubscribe",
      adminToken: "recharge-admin-token",
      recharge: { connected: true, customerLoggedIn: true, customerScope: true },
    });
    expect(ready.autoNavigate).toBe(false);
    expect(ready.cancelApiCalled).toBe(false);
    expect(ready.candidates.some((item) => item.source === "recharge" || item.url.includes("recharge"))).toBe(false);
    expect(ready.candidates.some((item) => item.url === "https://brand.example/unsubscribe")).toBe(true);
    expect(workspace.cancelledSubscriptions).toEqual([]);
    expect(workspace.recharge.customerLoggedIn).toBe(false);
  });
});

describe("Quikr channel guide", () => {
  it("builds a different guide for each channel and refuses an offer that is not in it", () => {
    const { workspace } = createAdminQuikr();
    const dtc = openQuikr(workspace, "dtc");
    const amazon = openQuikr(workspace, "amazon");

    expect(dtc.documentEditable).toBe(false);
    expect(dtc.document).toContain("Strawberry bar");
    expect(dtc.document).toContain("Welcome offer");
    expect(dtc.document).toContain("Subscribe");
    expect(dtc.document).not.toContain("Amazon coupon");
    expect(amazon.document).toContain("Amazon coupon");
    expect(amazon.document).not.toContain("Welcome offer");
    expect(amazon.document).not.toContain("Subscribe");
    expect(dtc.document).not.toMatch(/https?:\/\//);
    expect(amazon.document).not.toMatch(/https?:\/\//);

    const missed = matchQuikrIntent(workspace, {
      channel: "dtc",
      text: "give me 90 percent off",
      sn: "SN-A1",
    });
    expect(missed.candidates).toEqual([]);
    expect(missed.found).toBe(false);
    expect(missed.message).toBe("Not found");
    expect(page).toContain("Nothing in this guide matches that.");
    expect(page).toContain("Browse");
    expect(apiSource).toContain("loadQuikrLibrary");
  });
});

describe("Quikr unknown intent", () => {
  it("returns no candidates and does not navigate", () => {
    const { workspace } = createAdminQuikr();
    const boxId = workspace.cards.find((card) => card.sn === "SN-A1")?.boxId ?? "";
    saveCampaign(workspace, "dtc", {
      name: "Spring launch",
      startsAt: "2026-01-01T00:00:00.000Z",
      endsAt: "2027-01-01T00:00:00.000Z",
      audience: [{ kind: "batch", boxId }],
      blocks: [
        { block_type: "hero", payload: { title: "Spring launch" } },
        { block_type: "recommended_products", payload: { products: [] } },
        { block_type: "offer", payload: { kind: "store_promotion", id: "promo-1" } },
      ],
    });

    const unknown = matchQuikrIntent(workspace, {
      channel: "dtc",
      text: "what is the weather on mars",
      sn: "SN-A1",
      at: new Date("2026-06-01T00:00:00.000Z"),
      adminToken: "recharge-admin-token",
    });
    expect(unknown.candidates).toEqual([]);
    expect(unknown.autoNavigate).toBe(false);
    expect(unknown.cancelApiCalled).toBe(false);
    expect(workspace.cancelledSubscriptions).toEqual([]);

    const campaign = matchQuikrIntent(workspace, {
      channel: "dtc",
      text: "Spring launch",
      sn: "SN-A1",
      at: new Date("2026-06-01T00:00:00.000Z"),
    });
    expect(campaign.autoNavigate).toBe(false);
    expect(campaign.candidates).toContainEqual({
      title: "Spring launch",
      url: "campaign:camp-1",
      source: "campaign",
    });
    const missed = matchQuikrIntent(workspace, {
      channel: "dtc",
      text: "Spring launch",
      sn: "SN-NONE",
      at: new Date("2026-06-01T00:00:00.000Z"),
    });
    expect(missed.candidates.some((item) => item.source === "campaign")).toBe(false);
  });
});

describe("Quikr admin page", () => {
  it("renders the English Quikr screen without auto-navigation or a cancel call", () => {
    expect(page).toContain("window.BrandQuikrPage = BrandQuikrPage");
    expect(page).toContain("Delivery frequency");
    expect(page).toContain("data-quikr-link");
    expect(page).toContain("data-quikr-product");
    expect(page).toContain("data-quikr-candidate");
    expect(page).toContain('data-auto-navigate="false"');
    expect(page).toContain('data-document-editable="false"');
    expect(page).toContain("data-quikr-explanation");
    expect(page).toContain("Nothing in this guide matches that.");
    expect(page).toContain("does not cancel");
    expect(page).toContain("/api/admin/quikr");
    expect(page).toContain("brand-list-card");
    expect(page).toContain("brand-list-card-facts");
    expect(page).not.toContain("location.assign");
    expect(page).not.toContain("location.href");
    expect(page).not.toContain("adminToken");
    expect(page).not.toContain("Cancel subscription");

    expect(admin).toMatch(/<BrandQuikrPage[^>]*channel=\{channel\}/);
    expect(html).toContain("brand-quikr.jsx");
    expect(nav).not.toMatch(/\n  quikr: \{/);
    expect(routeSource).toContain("handleAdminQuikrApi");
    expect(routeSource).toContain("/api/admin/quikr");

    expect(domainSource).not.toContain("api.rechargeapps.com");
    expect(domainSource).not.toContain("X-Recharge-Access-Token");
    expect(domainSource).not.toMatch(/cancelSubscription|subscriptions\/\d+\/cancel/);
    expect(apiSource).not.toContain("api.rechargeapps.com");
    expect(apiSource).not.toContain("X-Recharge-Access-Token");
    expect(apiSource).not.toMatch(/cancelSubscription|subscriptions\/\d+\/cancel/);
  });
});
