import { getSupabase } from "../clients/supabase.client.js";
import { applyShopifyCatalogSync, claimShopifyCatalogSync, shopifyCollectionSyncSelection } from "../repositories/shopify-catalog-sync.repo.js";
import { readShopifyCollectionMembers } from "../repositories/shopify-collections.js";
import { readShopifyCatalog, shopifyCatalogSource } from "../repositories/shopify-catalog.js";

async function readCollectionSync(job: NonNullable<Awaited<ReturnType<typeof claimShopifyCatalogSync>>>) {
  const selection = await shopifyCollectionSyncSelection(job);
  if (!selection) return undefined;
  const source = await shopifyCatalogSource(job.customer_id);
  if (!source || source.shop_domain.toLowerCase() !== job.shop_domain ||
      source.updated_at !== job.connection_updated_at) return undefined;
  return { revision: selection.revision, snapshots: await readShopifyCollectionMembers(source, selection.ids) };
}

export async function runDailyShopifyCatalogSync() {
  for (let index = 0; index < 10; index++) {
    const job = await claimShopifyCatalogSync();
    if (!job) return;
    try {
      const { products,profileRows,profileObservedAt } = await readShopifyCatalog(job.customer_id, { dailyForShop: job.shop_domain });
      const collections = await readCollectionSync(job).catch(error => {
        console.warn("[shopify-catalog-sync] Kept the existing collection snapshot", job.customer_id,
          error instanceof Error ? error.message : error);
        return undefined;
      });
      const applied = collections ? await applyShopifyCatalogSync(job, products, collections)
        : await applyShopifyCatalogSync(job, products);
      if (!applied || !profileRows?.length) continue;
      for (let offset=0; offset<profileRows.length; offset+=25) {
        try {
          const {error} = await getSupabase().rpc("hommio_apply_product_profiles", {
            p_customer:job.customer_id,p_shop:job.shop_domain,p_observed:profileObservedAt,p_rows:profileRows.slice(offset,offset+25)
          });
          if (error) throw error;
        } catch {
          console.warn("[shopify-catalog-sync] Profile batch pending next sync",job.customer_id,offset);
        }
      }
    } catch (error) {
      // An incomplete snapshot leaves the previous successful result in place.
      // The database lease also sets the earliest time at which this store can be retried.
      console.warn("[shopify-catalog-sync] Store will retry after its lease", job.customer_id,
        error instanceof Error ? error.message : error);
    }
  }
}

export function startDailyShopifyCatalogSync(): () => void {
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      await runDailyShopifyCatalogSync();
    } catch (error) {
      console.warn("[shopify-catalog-sync] Could not check for due stores", error instanceof Error ? error.message : error);
    } finally {
      running = false;
    }
  };
  const timer = setInterval(tick, 5 * 60_000).unref();
  void tick();
  return () => clearInterval(timer);
}
