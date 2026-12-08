import type { ServerResponse } from "node:http";
import { getSupabase } from "../clients/supabase.client.js";
import { resolveTokiSecret } from "../integrations/toki-credentials.js";
import { readTokiRedemptionCatalog, TOKI_API_ORIGIN, TokiCatalogAccessError, TokiCatalogShopError } from "../integrations/toki-client.js";
import { TokiRefreshRejected } from "../integrations/toki-program.js";
import { errorJson, json } from "./http.js";

interface TokiCatalogConnection {
  status: string;
  secret_ref?: string | null;
  toki_shop_domain?: string | null;
  toki_provider_shop_id?: string | null;
  toki_reauthorization_required?: boolean;
  checked_at?: string | null;
}

export async function readTokiCatalogConnection(customerId: number): Promise<TokiCatalogConnection | null> {
  const db = getSupabase();
  const fields = "status,secret_ref,toki_shop_domain,toki_provider_shop_id,checked_at";
  const read = (columns: string) => db.from("hommio_integration").select(columns)
    .eq("customer_id", customerId).eq("provider", "toki").maybeSingle<TokiCatalogConnection>();
  const missingField = (code?: string) => code === "42703" || code === "PGRST204";
  let result = await read(fields + ",toki_reauthorization_required");
  if (missingField(result.error?.code)) result = await read(fields);
  if (missingField(result.error?.code)) result = await read("status");
  if (result.error) throw result.error;
  return result.data;
}

export function hasTokiCatalogConnection(connection: TokiCatalogConnection | null, shop: string | null):
  connection is TokiCatalogConnection & { secret_ref: string } {
  return Boolean(shop && connection?.status === "ready" && shop === connection.toki_shop_domain?.toLowerCase() &&
    connection.secret_ref && connection.toki_provider_shop_id && !connection.toki_reauthorization_required);
}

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
  const [connection, store] = await Promise.all([
    readTokiCatalogConnection(customerId),
    db.from("customer_shopify_config").select("shop_domain").eq("customer_id", customerId)
      .eq("status", "active").not("access_token_ref", "is", null).maybeSingle(),
  ]);
  if (store.error) throw store.error;
  const shop = store.data?.shop_domain?.toLowerCase() ?? null;
  if (!shop || !hasTokiCatalogConnection(connection, shop)) {
    json(res, 409, { code: "toki_setup_required", error: "Connect or reauthorize Toki for the current Shopify shop." });
    return;
  }
  const started = new Date().toISOString();
  let apiKey: string;
  try {
    apiKey = await resolveTokiSecret(customerId, connection.secret_ref);
  } catch (error) {
    if (error instanceof TokiRefreshRejected) {
      json(res, 409, { code: "toki_setup_required", error: "Reauthorize Toki in Integrations." });
    } else {
      errorJson(res, 409, "Update the saved Toki key in Integrations.");
    }
    return;
  }
  let catalog;
  try {
    catalog = await readTokiRedemptionCatalog({ apiKey, apiUrl: TOKI_API_ORIGIN }, shop);
  } catch (error) {
    if (error instanceof TokiCatalogAccessError) {
      json(res, 403, { code: "toki_setup_required", error: "Toki did not authorize this catalog. Check the merchant key and Manage API read access for this shop." });
    } else if (error instanceof TokiCatalogShopError) {
      json(res, 409, { code: "toki_setup_required", error: error.message });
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
