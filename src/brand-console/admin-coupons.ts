import type { Channel } from "../hommio/brand-console.js";
import {
  couponCatalogSource,
  everyonePoints,
  type Workspace,
  type WorkspaceCoupon,
} from "./workflows.js";

/**
 * Coupons are a separate layer from Products.
 * The list is the current source only. Unlock rows stay on the coupon.
 * DTC without Toki: Shopify. DTC with Toki: Toki, and Shopify rows stay stored.
 * Amazon: SP-API searchPromotions(COUPON) shape. No unlock.
 * Live pulls are not called here. Sync restores the seed facts and leaves unlock rows.
 */

export interface CouponJumpToki {
  kind: "toki";
  href: string;
}

export interface CouponJumpAsin {
  kind: "asin";
  href: string;
  asin: string;
}

export interface CouponAdminRow {
  id: string;
  channel: Channel;
  title: string;
  enabled: boolean;
  stock: number | null;
  points: number | null;
  pointsEditable: boolean;
  source: "shopify" | "toki" | "amazon";
  jump: CouponJumpToki | CouponJumpAsin | null;
  startsAt: string | null;
  endsAt: string | null;
  promotionId: string | null;
  status: string | null;
  schedule: string | null;
  asins: string[];
}

export interface CouponsAdminView {
  channel: Channel;
  source: "shopify" | "toki" | "amazon";
  tokiConnected: boolean;
  pointsSettings: boolean;
  coupons: CouponAdminRow[];
}

export interface CouponSettings {
  id: string;
  enabled: boolean;
  stock: number;
  points: number;
}

const SOURCE_FACTS: Record<string, Pick<WorkspaceCoupon, "title" | "status" | "startsAt" | "endsAt" | "schedule" | "asins" | "promotionId">> = {
  "c-dtc": {
    title: "Welcome offer",
    status: null,
    startsAt: "2026-01-01T00:00:00.000Z",
    endsAt: "2026-12-31T23:59:59.000Z",
    schedule: null,
    asins: [],
    promotionId: null,
  },
  "c-toki": {
    title: "Toki reward",
    status: "active",
    startsAt: null,
    endsAt: null,
    schedule: null,
    asins: [],
    promotionId: null,
  },
  "c-amz": {
    title: "Amazon coupon",
    status: "RUNNING",
    startsAt: null,
    endsAt: null,
    schedule: "2026-06-01 – 2026-06-30",
    asins: ["B0AMZCOUP1"],
    promotionId: "amz-coupon-1",
  },
};

export function couponSourceFor(workspace: Workspace, channel: Channel): CouponsAdminView["source"] {
  return couponCatalogSource(workspace, channel);
}

export function openCoupons(workspace: Workspace, channel: Channel): CouponsAdminView {
  const tokiConnected = workspace.console.tokiConnected;
  const source = couponSourceFor(workspace, channel);
  return {
    channel,
    source,
    tokiConnected,
    pointsSettings: channel === "dtc" && source === "shopify",
    coupons: workspace.coupons
      .filter((coupon) => coupon.channel === channel && coupon.source === source)
      .map((coupon) => presentCoupon(coupon, source)),
  };
}

export function configureCoupon(workspace: Workspace, channel: Channel, settings: CouponSettings): CouponsAdminView {
  if (channel !== "dtc") throw new Error("Amazon coupons do not use points");
  if (workspace.console.tokiConnected) throw new Error("Points are managed in Toki");
  const coupon = workspace.coupons.find((item) => item.id === settings.id && item.channel === channel);
  if (!coupon || coupon.source !== "shopify") throw new Error("Coupon is not on this channel");
  if (typeof settings.enabled !== "boolean") throw new Error("Enabled must be true or false");
  if (!Number.isInteger(settings.stock) || settings.stock < 0) throw new Error("Stock must be a non-negative integer");
  if (!Number.isInteger(settings.points) || settings.points < 0) throw new Error("Points must be a non-negative integer");
  coupon.enabled = settings.enabled;
  coupon.claimLimit = settings.stock;
  coupon.unlocks = [{ conditionKey: "points", audience: "everyone", points: settings.points, writable: true }];
  return openCoupons(workspace, channel);
}

/** Refresh the current source's name, status, and time. Unlock rows stay. */
export function syncCouponSource(workspace: Workspace, channel: Channel): CouponsAdminView {
  const source = couponSourceFor(workspace, channel);
  for (const coupon of workspace.coupons) {
    if (coupon.channel !== channel || coupon.source !== source) continue;
    const facts = SOURCE_FACTS[coupon.id];
    if (!facts) continue;
    coupon.title = facts.title;
    coupon.status = facts.status;
    coupon.startsAt = facts.startsAt;
    coupon.endsAt = facts.endsAt;
    coupon.schedule = facts.schedule;
    coupon.asins = [...facts.asins];
    coupon.promotionId = facts.promotionId;
  }
  return openCoupons(workspace, channel);
}

function presentCoupon(coupon: WorkspaceCoupon, source: CouponsAdminView["source"]): CouponAdminRow {
  if (source === "amazon" || coupon.channel === "amazon") {
    const asins = coupon.asins.map((asin) => asin.trim()).filter(Boolean);
    const asin = asins[0] || "";
    if (!asin) throw new Error("Amazon coupon is missing an ASIN");
    return {
      id: coupon.id,
      channel: "amazon",
      title: coupon.title,
      enabled: coupon.enabled,
      stock: null,
      points: null,
      pointsEditable: false,
      source: "amazon",
      jump: { kind: "asin", asin, href: `https://www.amazon.com/dp/${asin}` },
      startsAt: null,
      endsAt: null,
      promotionId: coupon.promotionId,
      status: coupon.status,
      schedule: coupon.schedule,
      asins,
    };
  }

  const toki = source === "toki";
  return {
    id: coupon.id,
    channel: coupon.channel,
    title: coupon.title,
    enabled: coupon.enabled,
    stock: toki ? null : coupon.claimLimit,
    points: toki ? null : everyonePoints(coupon),
    pointsEditable: !toki && coupon.source === "shopify",
    source: toki ? "toki" : "shopify",
    jump: toki ? { kind: "toki", href: `https://brand.example/toki/coupons/${coupon.externalId}` } : null,
    startsAt: toki ? null : coupon.startsAt,
    endsAt: toki ? null : coupon.endsAt,
    promotionId: null,
    status: coupon.status,
    schedule: null,
    asins: [],
  };
}
