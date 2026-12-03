import type { GuideEntry } from "../hommio/quikr-guide.js";
import { getSupabase } from "../clients/supabase.client.js";

interface Listing { asin: string; sku: string | null; variant_size: string | null; amazon_seller_pdp_url: string; selling_account_id: string }

// Only enrich products already in this brand’s catalog, from its own confirmed seller listing.
export function addConfirmedDetails(entries: GuideEntry[], listings: Listing[]) {
  for (const entry of entries) {
    if (entry.source !== "product") continue;
    const matches = listings.filter(item => item.amazon_seller_pdp_url === entry.url && entry.details.includes(item.asin));
    if (new Set(matches.map(item => item.selling_account_id)).size !== 1) continue;
    const facts = matches.flatMap(item => [
      ...(item.sku ? ["SKU: " + item.sku] : []), ...(item.variant_size ? ["Size: " + item.variant_size] : []),
    ]);
    entry.details = [...new Set([...entry.details, ...facts])];
  }
}

export async function readAmazonGuideDetails(customerId: number, entries: GuideEntry[]) {
  const urls = [...new Set(entries.filter(e => e.source === "product" && e.url).map(e => e.url))];
  for (let i = 0; i < urls.length; i += 20) {
    const {data, error} = await getSupabase().from("reorder_product_version")
      .select("asin,sku,variant_size,amazon_seller_pdp_url,selling_account_id,reorder_selling_account!inner(status)")
      .eq("customer_id",customerId).eq("is_current",true).eq("listing_confirmed",true)
      .eq("reorder_selling_account.status","active").in("status",["ready","active"])
      .in("amazon_seller_pdp_url", urls.slice(i,i+20));
    if (error) throw error;
    addConfirmedDetails(entries, data ?? []);
  }
}
