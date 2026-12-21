import { getSupabase } from "../clients/supabase.client.js";
import { cardCatalogProducts } from "./local-commerce-trace.js";
import type { Channel } from "../hommio/brand-console.js";
import { cardMediaUrl, cardOutbound, publicUrl } from "./card-outbound.js";

const shopifyProductId = /^gid:\/\/shopify\/Product\/([1-9][0-9]*)$/;
const shopifyDomain = /^[a-z0-9][a-z0-9-]*\.myshopify\.com$/;
const lookupProduct = `query PublicProductDestination($id: ID!) {
  product(id: $id) { id onlineStoreUrl }
}`;

async function publicShopifyProduct(shop: string, id: string, handle: string | null): Promise<string | null> {
  const signal = AbortSignal.timeout(3000);
  try {
    const reply = await fetch(new URL(`https://${shop}/api/2026-10/graphql.json`), {
      method: "POST",
      redirect: "error",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query: lookupProduct, variables: { id } }),
      signal,
    });
    if (reply.ok) {
      const result = await reply.json() as { data?: { product?: { id: string; onlineStoreUrl: string | null } } };
      if (result.data?.product?.id === id && result.data.product.onlineStoreUrl)
        return result.data.product.onlineStoreUrl;
    }
  } catch { /* The public Online Store endpoint may still expose the product. */ }
  if (!handle || !/^[\p{L}\p{N}_-]+$/u.test(handle)) return null;
  const path = `https://${shop}/products/${encodeURIComponent(handle)}`;
  try {
    const reply = await fetch(new URL(path + ".js"), { redirect: "error", signal });
    const product = reply.ok ? await reply.json() as { id?: number; handle?: string } : null;
    return product?.handle === handle && Number.isSafeInteger(product.id) &&
      String(product.id) === shopifyProductId.exec(id)?.[1] ? path : null;
  } catch { return null; }
}

export async function readCatalogProductDestination(customerId: number, channel: Channel, id: string, resolveLive = true, scopedCardSn?: string) {
  const db = getSupabase();
  const [{ data: row, error }, outbound] = await Promise.all([
    scopedCardSn ? cardCatalogProducts({customer_id:customerId,sn:scopedCardSn},[id]).then(rows=>({data:rows[0],error:null})) :
    db.from("hommio_product").select("title,url,image_url,price,external_id,quikr_source,handle")
      .eq("customer_id", customerId).eq("channel", channel).eq("id", id)
      .or("status.is.null,status.not.in.(draft,archived)").maybeSingle(),
    channel === "dtc" && resolveLive ? cardOutbound({ customer_id: customerId, channel }) : publicUrl,
  ]);
  if (error) throw error;
  if (!row) return null;

  const details = { id, title: row.title, imageUrl: cardMediaUrl(row.image_url), price: row.price };
  const shopify = channel === "dtc" && shopifyProductId.test(row.external_id ?? "");
  if (!resolveLive) return { product: { ...details, url: null }, ...(Boolean(publicUrl(row.url) || shopify) && { lookupStore: true }) };

  let url = outbound(row.url);
  if (shopify) {
    const { data: binding, error: bindingError } = await db.from("customer_shopify_config").select("shop_domain")
      .eq("customer_id", customerId).eq("status", "active").maybeSingle();
    if (bindingError) throw bindingError;
    const shop = binding?.shop_domain;
    if (!shop || !shopifyDomain.test(shop) || ("store" in row && row.store?.store_ref && row.store.store_ref !== shop) || (row.quikr_source && !row.quikr_source.startsWith(`https://${shop}/products/`))) url = null;
    else if (!url || !row.quikr_source) url = outbound(await publicShopifyProduct(shop, row.external_id, row.handle));
  }
  return { product: { ...details, url } };
}
