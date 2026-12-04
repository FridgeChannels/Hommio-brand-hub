import { applyShopifyCatalogSync, claimShopifyCatalogSync } from "../repositories/shopify-catalog-sync.repo.js";
import { readShopifyCatalog } from "../repositories/shopify-catalog.js";

export async function runDailyShopifyCatalogSync() {
  for (let index = 0; index < 10; index++) {
    const job = await claimShopifyCatalogSync();
    if (!job) return;
    try {
      const { products } = await readShopifyCatalog(job.customer_id, { dailyForShop: job.shop_domain });
      await applyShopifyCatalogSync(job, products);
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
