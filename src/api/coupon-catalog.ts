import {
  ensureCouponSeed,
  listCouponCatalog,
  saveCouponUnlock,
  syncCouponFacts,
} from "../repositories/hommio-coupon.repo.js";
import { applyCouponCatalog, type Workspace } from "../brand-console/workflows.js";

/** Coupons 页的清单以 hommio_coupon 为准。 */
export async function loadCouponCatalog(workspace: Workspace, customerId: number): Promise<void> {
  await ensureCouponSeed(customerId);
  applyCouponCatalog(workspace, await listCouponCatalog(customerId));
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
  await syncCouponFacts(customerId, source);
}
