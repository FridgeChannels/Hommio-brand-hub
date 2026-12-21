import { getSupabase } from "../clients/supabase.client.js";
import { getShopifyConfigByCustomerId } from "../repositories/customer-shopify-config.repo.js";
import { verifyConnectedStorefront } from "../api/admin-storefront.js";

export async function syncDueStorefronts() {
  const db = getSupabase();
  const { data, error } = await db.from("hommio_channel_content")
    .select("customer_id,storefront_grant_at,storefront_refresh_at")
    .eq("channel", "dtc").lte("storefront_refresh_at", new Date().toISOString())
    .order("storefront_refresh_at").limit(8);
  if (error) throw error;
  await Promise.all((data ?? []).map(async row => {
    const brand = row.customer_id;
    const write = async (patch: Record<string,string>) => {
      const { error } = await db.from("hommio_channel_content").update(patch)
        .eq("customer_id", brand).eq("channel", "dtc")
        .eq("storefront_grant_at", row.storefront_grant_at)
        .eq("storefront_refresh_at", row.storefront_refresh_at);
      if (error) throw error;
    };
    try {
      const config = await getShopifyConfigByCustomerId(brand, { activeOnly: true });
      if (!config || config.installed_at !== row.storefront_grant_at) return;
      const verified = await verifyConnectedStorefront(config);
      if (verified) {
        await write({ storefront_shop_domain: verified.domain, storefront_origin: verified.origin });
        return;
      }
    } catch {
      // Do not put provider responses or credentials in logs.
    }
    console.warn("Shopify domain verification deferred", brand);
    await write({ storefront_refresh_at: new Date(Date.now() + 600_000).toISOString() });
  }));
}
