import { getSupabase } from "../clients/supabase.client.js";
import type { ShopifyCollectionSnapshot } from "./shopify-collections.js";
import type { readShopifyCatalog } from "./shopify-catalog.js";

export interface ShopifyCatalogSyncJob {
  customer_id: number;
  shop_domain: string;
  run_id: string;
  connection_updated_at: string | null;
}

type CatalogProduct = Awaited<ReturnType<typeof readShopifyCatalog>>["products"][number];

export async function claimShopifyCatalogSync(): Promise<ShopifyCatalogSyncJob | null> {
  const { data, error } = await getSupabase().rpc("hommio_claim_shopify_catalog_sync")
    .maybeSingle<ShopifyCatalogSyncJob>();
  if (error) throw new Error(error.message);
  return data;
}

export async function applyShopifyCatalogSync(job: ShopifyCatalogSyncJob, products: CatalogProduct[],
  collections?: { revision: string; snapshots: ShopifyCollectionSnapshot[] },
): Promise<boolean> {
  const db = getSupabase();
  const args = {
    p_customer_id: job.customer_id,
    p_shop: job.shop_domain,
    p_run_id: job.run_id,
    p_connection_updated_at: job.connection_updated_at,
    p_products: products.map(product => ({
      external_id: product.id,
      title: product.title,
      tags: product.tags,
      url: product.url,
      handle: product.handle,
      vendor: product.vendor,
      product_type: product.productType,
      status: product.status,
      image_url: product.imageUrl,
      price: product.price,
      shopify_sku: product.sku,
      shopify_pack_size: product.packSize,
      quikr_details: product.quikrDetails,
      quikr_source: product.quikrSource,
      shopify_rating: product.shopifyRating,
      shopify_rating_count: product.shopifyRatingCount,
    })),
  };
  const { data, error } = collections
    ? await db.rpc("hommio_apply_shopify_catalog_and_collections", { ...args,
      p_collections: collections.snapshots, p_collections_revision: collections.revision,
    })
    : await db.rpc("hommio_apply_shopify_catalog_sync", args);
  if (error) throw new Error(error.message);
  return data === true;
}

export async function refreshShopifyFeaturedProducts(customerId: number, products: CatalogProduct[]) {
  const { error } = await getSupabase().rpc("hommio_refresh_dtc_featured_catalog", {
    p_customer: customerId,
    p_products: products.map(product => ({
      external_id: product.id,
      quikr_source: product.quikrSource,
      shopify_rating: product.shopifyRating,
      shopify_rating_count: product.shopifyRatingCount,
    })),
  });
  if (error && !["PGRST202", "42883"].includes(error.code)) throw new Error(error.message);
}

export async function readShopifyCatalogNotice(customerId: number) {
  const { data, error } = await getSupabase().rpc("hommio_read_shopify_catalog_sync", { p_customer_id: customerId })
    .maybeSingle<{ finished_at: string; added: number; updated: number; removed: number }>();
  if (error && error.code !== "PGRST202" && error.code !== "42883") throw new Error(error.message);
  if (!data) return null;
  return { finishedAt: data.finished_at, added: data.added, updated: data.updated, removed: data.removed };
}

export async function shopifyCollectionSyncSelection(job: ShopifyCatalogSyncJob) {
  const { data, error } = await getSupabase().rpc("hommio_read_dtc_collection_settings", { p_customer: job.customer_id });
  if (error && !["PGRST202", "42883"].includes(error.code)) throw error;
  if (!data?.collections?.length) return null;
  return { revision: data.revision as string, ids: data.collections.map(({ id }: { id: string }) => id) as string[] };
}
