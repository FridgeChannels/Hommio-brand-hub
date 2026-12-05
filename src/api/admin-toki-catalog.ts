import type { ServerResponse } from "node:http";
import { getSupabase } from "../clients/supabase.client.js";
import { resolveTokiSecret } from "../integrations/toki-credentials.js";
import { readTokiRedemptionCatalog, TOKI_API_ORIGIN, TokiCatalogAccessError, TokiCatalogShopError } from "../integrations/toki-client.js";
import { errorJson, json } from "./http.js";

export async function readStoredTokiCatalog(customerId: number, shop: string | null) {
  if (!shop) return { entries: [], syncedAt: null };
  const { data, error } = await getSupabase().from("hommio_toki_catalog").select("entries,synced_at,wallet_published")
    .eq("customer_id", customerId).eq("shop_domain", shop).maybeSingle();
  if (error?.code === "PGRST205" || error?.code === "42P01") return { entries: [], syncedAt: null, needsMigration: true };
  if (error) throw error;
  return { entries: data?.entries ?? [], syncedAt: data?.synced_at ?? null, walletPublished: data?.wallet_published ?? null };
}

export async function syncTokiCatalog(res: ServerResponse, customerId: number) {
  const db = getSupabase();
  const [integration, store] = await Promise.all([
    db.from("hommio_integration").select("status,secret_ref,toki_shop_domain,toki_provider_shop_id,checked_at")
      .eq("customer_id", customerId).eq("provider", "toki").maybeSingle(),
    db.from("customer_shopify_config").select("shop_domain").eq("customer_id", customerId)
      .eq("status", "active").maybeSingle(),
  ]);
  if (integration.error || store.error) throw integration.error || store.error;
  const shop = store.data?.shop_domain?.toLowerCase();
  const connection = integration.data;
  if (!shop || connection?.status !== "ready" || shop !== connection.toki_shop_domain || !connection.secret_ref || !connection.toki_provider_shop_id) {
    errorJson(res, 409, "Connect Toki to the current Shopify shop before syncing rewards.");
    return;
  }
  const started = new Date().toISOString();
  const apiKey = await resolveTokiSecret(customerId,connection.secret_ref).catch(() => null);
  if (!apiKey) {
    errorJson(res, 409, "Update the saved Toki key in Integrations.");
    return;
  }
  let catalog;
  try {
    catalog = await readTokiRedemptionCatalog({ apiKey, apiUrl: TOKI_API_ORIGIN }, shop);
  } catch (error) {
    if (error instanceof TokiCatalogAccessError) {
      errorJson(res, 403, "Toki did not authorize this catalog. Check the merchant key and Manage API read access for this shop.");
    } else if (error instanceof TokiCatalogShopError) {
      errorJson(res, 409, error.message);
    } else {
      errorJson(res, 502, "Toki did not return a complete catalog. The last synced catalog is still available.");
    }
    return;
  }
  const { error } = await db.rpc("hommio_refresh_toki_catalog", {
    p_customer: customerId, p_shop: shop, p_toki_shop_id: catalog.shopId, p_checked_at: connection.checked_at,
    p_started: started, p_entries: catalog.entries, p_storefront_url: catalog.storefrontUrl, p_wallet_published: catalog.walletPublished,
  });
  if (error) {
    if (error.code === "55000") {
      errorJson(res, 409, error.message);
      return;
    }
    throw error;
  }
  json(res, 200, await readStoredTokiCatalog(customerId, shop));
}
