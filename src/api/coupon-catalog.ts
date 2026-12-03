import { syncCampaignsFromShopify } from "../coupons/sync-campaigns-from-shopify.js";
import {
  isHistoricalCouponSample,
  listCouponCatalog,
  saveCouponUnlock,
} from "../repositories/hommio-coupon.repo.js";
import { applyCouponCatalog, type Workspace } from "../brand-console/workflows.js";

/** Coupons 页的清单以 hommio_coupon 为准。 */
export async function loadCouponCatalog(workspace: Workspace, customerId: number): Promise<void> {
  const rows = await listCouponCatalog(customerId);
  applyCouponCatalog(workspace, rows.filter(row => !isHistoricalCouponSample(row)));
}

export async function storeCouponUnlock(
  customerId: number,
  couponId: string,
  enabled: boolean,
  claimLimit: number,
  points: number,
): Promise<void> {
  await saveCouponUnlock(customerId, couponId, enabled, claimLimit, points);
}

export async function storeCouponSync(
  customerId: number,
  source: "shopify" | "toki" | "amazon",
): Promise<void> {
  if (source !== "shopify") throw new Error("No authorized sync is configured for this source.");
  await syncCampaignsFromShopify(customerId);
}
