import { resolveShopifyAdminToken } from "../shopify/admin-token.js";
import { ShopifyAdminAuthorizationError } from "../clients/shopify.client.js";
import {
  inferDistributionModeFromShopifyUsageLimit,
  type FcCouponCampaign,
  type FreeShippingRules,
  type ShopifyCombinesWith,
} from "./coupon.types.js";
import { generateRandomSuffix, isFcCreatedCouponCampaign } from "./generate-code.js";
import {
  fetchAllShopifyCodeDiscountSnapshots,
  fetchShopifyCodeDiscountSnapshotsByNodeIds,
  type ShopifyCampaignSnapshot,
} from "../shopify/discount-sync.api.js";
import * as campaignRepo from "../repositories/coupon-campaign.repo.js";
import { getShopifyConfigByCustomerId } from "../repositories/customer-shopify-config.repo.js";
import { getConnectedShopifyConfig } from "../lib/shopify-connected-config.js";

export interface SyncCampaignsResult {
  imported: number;
  updated: number;
  unchanged: number;
  notFoundInShopify: number;
  pausedLocally: number;
  skipped: number;
}

function numEqual(a: number | null | undefined, b: number | null | undefined): boolean {
  const na = a ?? null;
  const nb = b ?? null;
  if (na == null && nb == null) return true;
  if (na == null || nb == null) return false;
  return Math.abs(na - nb) < 0.0001;
}

function strEqual(a: string | null | undefined, b: string | null | undefined): boolean {
  return (a ?? null) === (b ?? null);
}

function combinesWithEqual(
  a: ShopifyCombinesWith | null | undefined,
  b: ShopifyCombinesWith | null | undefined,
): boolean {
  if (a == null && b == null) return true;
  if (a == null || b == null) return false;
  return (
    a.productDiscounts === b.productDiscounts
    && a.orderDiscounts === b.orderDiscounts
    && a.shippingDiscounts === b.shippingDiscounts
  );
}

function freeShippingRulesEqual(
  a: FreeShippingRules | null | undefined,
  b: FreeShippingRules | null | undefined,
): boolean {
  if (a == null && b == null) return true;
  if (a == null || b == null) return false;
  const destEqual =
    a.shippingDestination.mode === b.shippingDestination.mode
    && JSON.stringify(a.shippingDestination.countries ?? []) === JSON.stringify(b.shippingDestination.countries ?? [])
    && a.shippingDestination.includeRestOfWorld === b.shippingDestination.includeRestOfWorld;
  const maxEqual =
    a.maximumShippingPrice?.amount === b.maximumShippingPrice?.amount
    && (a.maximumShippingPrice?.currencyCode ?? null) === (b.maximumShippingPrice?.currencyCode ?? null);
  return destEqual && maxEqual;
}

function campaignKeyFromShopifyNodeId(nodeId: string): string {
  const numeric = nodeId.match(/(\d+)$/)?.[1];
  return numeric ? `shopify_${numeric}` : `shopify_${generateRandomSuffix(8).toLowerCase()}`;
}

async function resolveImportCampaignKey(
  customerId: number,
  nodeId: string,
): Promise<string> {
  const base = campaignKeyFromShopifyNodeId(nodeId);
  if (!(await campaignRepo.findCampaignByKey(customerId, base))) {
    return base;
  }

  for (let i = 2; i <= 20; i++) {
    const candidate = `${base}_${i}`;
    if (!(await campaignRepo.findCampaignByKey(customerId, candidate))) {
      return candidate;
    }
  }

  throw new Error(`Could not generate unique campaign key for Shopify discount ${nodeId}`);
}

export function mergeShopifySnapshotWithLocalCampaign(
  local: FcCouponCampaign,
  remote: ShopifyCampaignSnapshot,
): ShopifyCampaignSnapshot {
  const distributionMode = isFcCreatedCouponCampaign(local.campaign_key)
    ? local.distribution_mode
    : inferDistributionModeFromShopifyUsageLimit(remote.shopifyUsageLimit);

  return {
    ...remote,
    distributionMode,
    ...(isFcCreatedCouponCampaign(local.campaign_key)
      ? { discountTarget: local.discount_target ?? remote.discountTarget }
      : {}),
  };
}

function campaignDiffers(
  local: FcCouponCampaign,
  remote: ShopifyCampaignSnapshot,
): boolean {
  return (
    local.name !== remote.title
    || local.discount_type !== remote.discountType
    || !numEqual(local.value, remote.value)
    || !numEqual(local.min_purchase_amount, remote.minPurchaseAmount)
    || !numEqual(local.min_purchase_quantity, remote.minPurchaseQuantity)
    || !numEqual(local.usage_limit, remote.usageLimit)
    || local.once_per_customer !== remote.oncePerCustomer
    || !numEqual(local.shopify_usage_limit, remote.shopifyUsageLimit)
    || local.distribution_mode !== remote.distributionMode
    || !strEqual(local.discount_target, remote.discountTarget)
    || !strEqual(local.currency_code, remote.currencyCode)
    || !combinesWithEqual(local.shopify_combines_with, remote.combinesWith)
    || !freeShippingRulesEqual(local.shopify_free_shipping_rules, remote.freeShippingRules)
    || !strEqual(local.starts_at, remote.startsAt)
    || !strEqual(local.ends_at, remote.endsAt)
    || local.status !== remote.status
    || local.shopify_discount_title !== remote.title
  );
}

export async function syncCampaignsFromShopify(
  customerId: number,
): Promise<SyncCampaignsResult> {
  const config = await getConnectedShopifyConfig(customerId);
  if (!config) {
    throw new Error("Shopify is not configured or authorization is incomplete");
  }

  const accessToken = await resolveShopifyAdminToken(config);
  const { snapshots: shopifyByNodeId, skipped } = await fetchAllShopifyCodeDiscountSnapshots(
    config.shop_domain,
    accessToken,
    config.api_version,
  );

  const localCampaigns = await campaignRepo.listCampaignsByCustomerId(customerId);
  const localByNodeId = new Map(
    localCampaigns
      .filter((campaign) => campaign.shopify_discount_node_id)
      .map((campaign) => [campaign.shopify_discount_node_id as string, campaign]),
  );

  let imported = 0;
  let updated = 0;
  let unchanged = 0;

  for (const [nodeId, remote] of shopifyByNodeId) {
    const local = localByNodeId.get(nodeId);
    if (!local) {
      const campaignKey = await resolveImportCampaignKey(customerId, nodeId);
      await campaignRepo.insertCampaignFromShopifySnapshot(customerId, campaignKey, remote);
      imported += 1;
      continue;
    }

    const effectiveRemote = mergeShopifySnapshotWithLocalCampaign(local, remote);

    if (campaignDiffers(local, effectiveRemote)) {
      await campaignRepo.applyShopifyCampaignSnapshot(
        customerId,
        local.campaign_id,
        effectiveRemote,
      );
      updated += 1;
    } else {
      unchanged += 1;
    }
  }

  let notFoundInShopify = 0;
  let pausedLocally = 0;
  for (const local of localCampaigns) {
    const nodeId = local.shopify_discount_node_id;
    const missingFromShopify = Boolean(nodeId && !shopifyByNodeId.has(nodeId));
    const cannotSyncFromShopify = !nodeId || missingFromShopify;

    if (!cannotSyncFromShopify) {
      continue;
    }

    if (missingFromShopify) {
      notFoundInShopify += 1;
    }

    if (local.status === "paused") {
      continue;
    }

    await campaignRepo.updateCampaignById(customerId, local.campaign_id, { status: "paused" });
    pausedLocally += 1;
  }

  return { imported, updated, unchanged, notFoundInShopify, pausedLocally, skipped };
}

export class ShopifyCouponAuthorizationError extends Error {
  constructor(readonly shopDomain: string | null) {
    super("Shopify discount authorization is required.");
  }
}

async function readAuthorizedDiscounts<T>(customerId: number, read: (shop: string, token: string, apiVersion?: string) => Promise<T>) {
  const config = await getShopifyConfigByCustomerId(customerId);
  if (config?.status !== "active") throw new ShopifyCouponAuthorizationError(null);
  if (!config.access_token_ref) throw new ShopifyCouponAuthorizationError(config.shop_domain);
  try {
    return await read(config.shop_domain, await resolveShopifyAdminToken(config), config.api_version);
  } catch (error) {
    if (error instanceof ShopifyAdminAuthorizationError) throw new ShopifyCouponAuthorizationError(config.shop_domain);
    throw error;
  }
}

export async function previewShopifyCodeDiscounts(customerId: number, inventoryIds?: ReadonlySet<string>) {
  return (await readAuthorizedDiscounts(customerId,(shop,token,version) =>
    fetchAllShopifyCodeDiscountSnapshots(shop,token,version,inventoryIds))).snapshots;
}

export function readShopifyCodeDiscountsByIds(customerId: number, nodeIds: string[]) {
  return readAuthorizedDiscounts(customerId,(shop,token,apiVersion) =>
    fetchShopifyCodeDiscountSnapshotsByNodeIds(shop,token,nodeIds,apiVersion));
}

function requireActiveDiscount(row: ShopifyCampaignSnapshot | undefined, now: number): ShopifyCampaignSnapshot {
  const started = row?.startsAt == null || Date.parse(row.startsAt) <= now;
  const unexpired = row?.endsAt == null || Date.parse(row.endsAt) > now;
  if (!row || (row.shopifyStatus ?? row.status) !== "active" || row.noAvailableCodes || !started || !unexpired) {
    throw new Error("One or more discounts are no longer available. Select Sync coupons and choose active discounts with available codes.");
  }
  return row;
}

export async function importSelectedShopifyCodeDiscounts(customerId: number,nodeIds: string[]):
  Promise<{campaign:FcCouponCampaign; snapshot:ShopifyCampaignSnapshot}[]> {
  const snapshots = await readAuthorizedDiscounts(customerId,(shop,token,version) =>
    fetchShopifyCodeDiscountSnapshotsByNodeIds(shop,token,nodeIds,version,true));
  // Check the complete selection from the connected shop before creating even the first issuer.
  const now = Date.now();
  const selected = nodeIds.map(id => requireActiveDiscount(snapshots.get(id), now));
  const imported: {campaign:FcCouponCampaign; snapshot:ShopifyCampaignSnapshot}[] = [];
  for (const snapshot of selected) {
    const {nodeId} = snapshot;
    let campaign = await campaignRepo.findCampaignByShopifyNodeId(customerId,nodeId);
    if (!campaign) {
      try {
        campaign = await campaignRepo.insertCampaignFromShopifySnapshot(
          customerId, await resolveImportCampaignKey(customerId,nodeId), snapshot,
        );
      } catch (error) {
        if (!error || typeof error !== "object" || !("code" in error) || error.code !== "23505") throw error;
        campaign = await campaignRepo.findCampaignByShopifyNodeId(customerId,nodeId);
        if (!campaign) throw error;
      }
    }
    imported.push({campaign,snapshot});
  }
  // A large batch can cross a discount's cutoff while looking up its issuers.
  const preparedAt = Date.now();
  for (const snapshot of selected) requireActiveDiscount(snapshot, preparedAt);
  return imported;
}
