import type { IncomingMessage, ServerResponse } from "node:http";
import { AMAZON_AUTHORIZED_CATALOG, SHOPIFY_PRODUCT_SEED } from "../brand-console/admin-products.js";
import { couponCatalogSource, createWorkspace } from "../brand-console/workflows.js";
import { getSupabase } from "../clients/supabase.client.js";
import type { Channel } from "../hommio/brand-console.js";
import { AuthError } from "../lib/auth/errors.js";
import { errorJson, json } from "./http.js";
import { loadTokiStatus } from "./membership-premises.js";
import { hasSecret } from "../clients/secrets.client.js";
import { getShopifyConfigByCustomerId } from "../repositories/customer-shopify-config.repo.js";
import { listSellingAccounts } from "../repositories/reorder-amazon.repo.js";
import { handleSetupChecklist } from "./setup-checklist-live.js";
import { configCustomerIdFor, requireCurrentCustomer } from "./tenant-context.js";

async function catalogState(customerId: number, channel: Channel, sampleIds: string[], source?: string) {
  const table = source ? "hommio_coupon" : "hommio_product";
  let query = getSupabase().from(table).select("external_id").eq("customer_id", customerId).eq("channel", channel);
  if (source) query = query.eq("source", source);
  // Each sample ID occurs at most once in this catalog.
  const { data, error } = await query.limit(sampleIds.length + 1).retry(false);
  if (error) throw error;
  if (!data.length) return "empty";
  return data.every(row => sampleIds.includes(row.external_id)) ? "sample" : "available";
}

async function check<T>(read: Promise<T>): Promise<T | null> {
  try {
    return await read;
  } catch {
    return null;
  }
}

async function storeConnected(configId: number, channel: Channel, live: boolean) {
  if (channel === "amazon") {
    const accounts = await listSellingAccounts(configId);
    const hasSeller = accounts.some(account => account.seller_id?.trim());
    // A saved seller ID establishes a catalog scope, not external authorization.
    return live && hasSeller ? null : hasSeller;
  }
  const shop = await getShopifyConfigByCustomerId(configId, { activeOnly: live });
  return Boolean(shop?.shop_domain?.trim() && shop.access_token_ref && await hasSecret(shop.access_token_ref));
}

async function hasBatches(customerId: number, channel: Channel) {
  // An order without a channel row belongs to DTC. Exclude Amazon explicitly
  // so legacy orders with a box still count, regardless of the list page size.
  const amazon = channel === "amazon" ? "hommio_order_channel!inner()" : "hommio_order_channel()";
  let query = getSupabase().from("order").select(`id,hommio_box!inner(),amazon:${amazon}`)
    .eq("customer_id", customerId).eq("amazon.channel", "amazon");
  if (channel === "dtc") query = query.is("amazon", null);
  const { data, error } = await query.limit(1).retry(false);
  if (error) throw error;
  return data.length > 0;
}

async function hasPublication(customerId: number, channel: Channel) {
  const { data, error } = await getSupabase().from("hommio_campaign").select("id")
    .eq("customer_id", customerId).eq("channel", channel).eq("status", "published").limit(1).retry(false);
  if (error) throw error;
  return data.length > 0;
}

async function readSetupFacts(customerId: number, configId: number, channel: Channel, live: boolean) {
  const workspace = createWorkspace();
  const loyaltyCheck = channel === "dtc"
    ? check(loadTokiStatus(workspace, customerId).then(() => workspace.console.tokiConnected))
    : Promise.resolve(null);
  const productSamples = channel === "dtc" ? SHOPIFY_PRODUCT_SEED : AMAZON_AUTHORIZED_CATALOG;
  const [store, loyalty, products, rewards, batches, published] = await Promise.all([
    check(storeConnected(configId, channel, live)),
    loyaltyCheck,
    check(catalogState(customerId, channel, productSamples.map(item => item.id))),
    live && channel === "amazon" ? null : check(loyaltyCheck.then(connected => {
      if (channel === "dtc" && connected === null) return null;
      const source = couponCatalogSource(workspace, channel);
      const samples = workspace.coupons.filter(item => item.source === source).map(item => item.externalId);
      return catalogState(customerId, channel, samples, source);
    })),
    check(hasBatches(customerId, channel)),
    check(hasPublication(customerId, channel)),
  ]);
  return { store, loyalty, products, rewards, batches, published };
}

export async function handleSetupStatus(req: IncomingMessage, res: ServerResponse, url: URL): Promise<void> {
  res.setHeader("Cache-Control", "private, no-store");
  if (req.method !== "GET" && url.searchParams.get("view") !== "checklist") return errorJson(res, 405, "Method not allowed");
  try {
    const current = await requireCurrentCustomer(req, res);
    const channel = url.searchParams.get("channel") === "amazon" ? "amazon" : "dtc";
    if (url.searchParams.get("view") === "checklist") return await handleSetupChecklist(req, res, url, current, channel);
    const customerId = Number(current.customer.id);
    const live = url.searchParams.get("view") === "live";
    json(res, 200, await readSetupFacts(customerId, live ? customerId : configCustomerIdFor(current), channel, live));
  } catch (err) {
    errorJson(res, err instanceof AuthError ? err.statusCode : 500, err instanceof AuthError ? err.message : "Could not check setup");
  }
}
