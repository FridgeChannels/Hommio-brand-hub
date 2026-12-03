import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  configureCoupon,
  couponSourceFor,
  openCoupons,
  syncCouponSource,
} from "../../src/brand-console/admin-coupons.js";
import { applyCouponCatalog, brandView, createWorkspace } from "../../src/brand-console/workflows.js";
import { connectToki } from "../../src/hommio/brand-console.js";

const page = readFileSync(new URL("../../src/dashboard/components/brand-coupons.jsx", import.meta.url), "utf8");
const api = readFileSync(new URL("../../src/api/admin-coupons.ts", import.meta.url), "utf8");
const campaignApi = readFileSync(new URL("../../src/api/admin-campaigns.ts", import.meta.url), "utf8");
const admin = readFileSync(new URL("../../src/dashboard/components/admin.jsx", import.meta.url), "utf8");
const nav = readFileSync(new URL("../../src/dashboard/lib/brand-admin-nav.js", import.meta.url), "utf8");

describe("Admin coupons", () => {
  it("opens on the list and saves one Shopify coupon without opening a form first", () => {
    const workspace = createWorkspace();
    expect(workspace.console.tokiConnected).toBe(false);
    expect(openCoupons(workspace, "dtc").coupons.map((coupon) => coupon.id)).toEqual(["c-dtc"]);
    expect(page).not.toContain("body.coupons[0]");
    expect(page).toContain("data-coupon-sync");
    expect(page).toContain("data-coupon-back");
    expect(page).not.toContain("data-connect-toki");

    const saved = configureCoupon(workspace, "dtc", {
      id: "c-dtc",
      enabled: true,
      stock: 20,
      points: 100,
    });

    expect(saved).toMatchObject({
      channel: "dtc",
      source: "shopify",
      tokiConnected: false,
      pointsSettings: true,
    });
    expect(couponSourceFor(workspace, "dtc")).toBe("shopify");
    expect(saved.coupons).toEqual([
      expect.objectContaining({
        id: "c-dtc",
        channel: "dtc",
        enabled: true,
        stock: 20,
        points: 100,
        pointsEditable: true,
        source: "shopify",
        startsAt: expect.any(String),
        endsAt: expect.any(String),
      }),
    ]);
    expect(workspace.coupons.find((coupon) => coupon.id === "c-dtc")).toMatchObject({
      enabled: true,
      claimLimit: 20,
      source: "shopify",
      unlocks: [{ conditionKey: "points", audience: "everyone", points: 100, writable: true }],
    });
    expect(saved.coupons.map((coupon) => coupon.id)).not.toContain("c-amz");
    expect(saved.coupons.map((coupon) => coupon.id)).not.toContain("c-toki");
    expect(page).toContain("Points for everyone");
    expect(page).toContain("data-coupon-points");
    expect(page).toContain("/api/admin/coupons");
  });

  it("refreshes source facts and leaves the saved unlock row alone", () => {
    const workspace = createWorkspace();
    configureCoupon(workspace, "dtc", { id: "c-dtc", enabled: true, stock: 20, points: 100 });
    const coupon = workspace.coupons.find((item) => item.id === "c-dtc");
    coupon!.title = "Renamed locally";

    const view = syncCouponSource(workspace, "dtc");

    expect(view.coupons[0]).toMatchObject({ id: "c-dtc", title: "Welcome offer", points: 100, stock: 20 });
    expect(workspace.coupons.find((item) => item.id === "c-dtc")?.unlocks).toEqual([
      { conditionKey: "points", audience: "everyone", points: 100, writable: true },
    ]);
    expect(api).toContain("loadCouponCatalog");
    expect(api).toContain('action === "sync"');
  });

  it("lists Toki coupons after Toki connects and keeps the Shopify unlock off that list", () => {
    const workspace = createWorkspace();
    configureCoupon(workspace, "dtc", { id: "c-dtc", enabled: true, stock: 20, points: 100 });
    connectToki(workspace.console);

    const view = openCoupons(workspace, "dtc");
    expect(couponSourceFor(workspace, "dtc")).toBe("toki");
    expect(view).toMatchObject({ source: "toki", pointsSettings: false, tokiConnected: true });
    expect(view.coupons.map((coupon) => coupon.id)).toEqual(["c-toki"]);
    expect(view.coupons[0]).toMatchObject({
      source: "toki",
      points: null,
      pointsEditable: false,
      stock: null,
      jump: { kind: "toki", href: expect.stringMatching(/toki/i) },
    });
    expect(workspace.coupons.find((coupon) => coupon.id === "c-dtc")?.unlocks).toEqual([
      { conditionKey: "points", audience: "everyone", points: 100, writable: true },
    ]);
    expect(() => configureCoupon(workspace, "dtc", {
      id: "c-dtc",
      enabled: false,
      stock: 1,
      points: 1,
    })).toThrow(/Toki/i);
    expect(page).toContain("Use in Toki");
    expect(page).toContain("data-coupon-use");
  });

  it("shows only Amazon coupons, with an ASIN jump and no unlock", () => {
    const workspace = createWorkspace();
    configureCoupon(workspace, "dtc", { id: "c-dtc", enabled: true, stock: 20, points: 100 });

    const amazon = openCoupons(workspace, "amazon");
    expect(amazon).toMatchObject({ channel: "amazon", source: "amazon", pointsSettings: false });
    expect(amazon.coupons.map((coupon) => coupon.id)).toEqual(["c-amz"]);
    expect(amazon.coupons[0]).toMatchObject({
      points: null,
      pointsEditable: false,
      stock: null,
      source: "amazon",
      promotionId: "amz-coupon-1",
      status: "RUNNING",
      asins: ["B0AMZCOUP1"],
    });
    expect(amazon.coupons[0].jump).toMatchObject({
      kind: "asin",
      asin: "B0AMZCOUP1",
      href: "https://www.amazon.com/dp/B0AMZCOUP1",
    });
    expect(workspace.coupons.find((coupon) => coupon.id === "c-amz")?.unlocks).toEqual([]);
    expect(() => configureCoupon(workspace, "amazon", {
      id: "c-amz",
      enabled: true,
      stock: 1,
      points: 5,
    })).toThrow(/Amazon/i);
    expect(page).toContain("Open ASIN");
    expect(page).toContain("Promotion ID");
    expect(admin).toContain("<BrandCouponsPage channel={channel} />");
    expect(nav).not.toContain("Connect Shopify before creating coupons");
    expect(brandView(workspace, "amazon").coupons.map((coupon) => coupon.id)).toContain("c-amz");
  });

  it("uses the database catalog for the coupon list", () => {
    const workspace = createWorkspace();
    applyCouponCatalog(workspace, [
      {
        id: "db-shop",
        channel: "dtc",
        source: "shopify",
        externalId: "shopify-welcome",
        title: "From the table",
        status: null,
        startsAt: "2026-01-01T00:00:00.000Z",
        endsAt: "2026-12-31T23:59:59.000Z",
        schedule: null,
        enabled: true,
        claimLimit: 8,
        asins: [],
        unlocks: [{ conditionKey: "points", audience: "everyone", points: 40, writable: true }],
      },
    ]);

    expect(workspace.coupons.map((coupon) => coupon.id)).toEqual(["db-shop"]);
    expect(openCoupons(workspace, "dtc").coupons[0]).toMatchObject({
      id: "db-shop",
      title: "From the table",
      stock: 8,
      points: 40,
    });
    expect(api).toContain("loadCouponCatalog");
    expect(campaignApi).toContain("listCouponCatalog(customerId)");
    expect(campaignApi).toContain("applyCouponCatalog(workspace, coupons)");
  });
});
