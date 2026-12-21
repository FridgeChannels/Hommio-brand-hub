import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { getSupabase } from "../clients/supabase.client.js";
import type { CardContext } from "./registered-card.js";

export function isolatedCardRuntime() {
  return process.env.NODE_ENV === "development" && process.env.SUPABASE_URL === "http://127.0.0.1:58531" &&
    process.env.HOMMIO_CONSUMER_ORIGIN === "http://127.0.0.1:5173";
}

export function localCommerceEnabled(card: CardContext) {
  return isolatedCardRuntime() && card.channel === "dtc" && !card.toki;
}

export interface CommerceStore {
  store_scope_id: string | null;
  scope_epoch: string | null;
  route_id: string | null;
  route_version: string | null;
  store_ref?: string | null;
  basis?: string;
}
export interface CardCatalogProduct {
  id: string; title: string; url: string | null; image_url: string | null; price: string | null;
  external_id: string; quikr_source: string | null; handle: string | null; store: CommerceStore;
}
export async function cardCatalogProducts(card: Pick<CardContext,"customer_id"|"sn">, ids: string[]) {
  if (!ids.length) return [];
  const {data,error} = await getSupabase().rpc("hommio_card_catalog_products", {
    p_customer: card.customer_id, p_sn: card.sn, p_ids: ids,
  });
  if (error) throw error;
  return (data ?? []) as CardCatalogProduct[];
}

// Bind reported placement to what this card actually received, including collection products.
const key = randomBytes(32);
function signature(card: CardContext, body: string) {
  return createHmac("sha256", key).update(JSON.stringify([card.customer_id,card.channel,card.sn,body])).digest();
}
export function deliveredSlot(card: CardContext, product: unknown, placement: string, position: number, creative: unknown, campaign?: string, store?: CommerceStore) {
  if (typeof product !== "string") return null;
  const version = createHash("sha256").update(JSON.stringify(creative)).digest("hex");
  const body = Buffer.from(JSON.stringify({product_id:product, placement, position, content_version:version,
    ...(store && {store}), ...(campaign && {campaign_id:campaign})})).toString("base64url");
  return body + "." + signature(card,body).toString("base64url");
}
export function readSlot(card: CardContext, token: unknown) {
  if (typeof token !== "string" || token.length > 2048) return null;
  const parts = token.split(".");
  if(parts.length !== 2) return null;
  const supplied=Buffer.from(parts[1],"base64url"), expected=signature(card,parts[0]);
  if(supplied.length !== expected.length || !timingSafeEqual(supplied,expected)) return null;
  return JSON.parse(Buffer.from(parts[0],"base64url").toString()) as {product_id:string; placement:string;position:number;content_version:string;campaign_id?:string;store?:CommerceStore};
}

export const cartActions = ["cart_add","cart_quantity_change","cart_remove"];
export function cartChange(name:string, p:Record<string,unknown>, uuid:RegExp) {
  const integer=(v:unknown)=>typeof v==="string" && /^(0|[1-9]\d{0,14})$/.test(v);
  if(![p.product_id,p.cart_id].every(v=>typeof v==="string" && uuid.test(v)) ||
    typeof p.variant_id!=="string" || !/^[1-9]\d{0,19}$/.test(p.variant_id) ||
    ![p.quantity_before,p.quantity_after,p.sequence].every(integer) || Number(p.sequence)<1) return null;
  const before=Number(p.quantity_before), after=Number(p.quantity_after);
  if(name==="cart_add" && after!==before+1 || name==="cart_remove" && !(before>0 && after===0) ||
     name==="cart_quantity_change" && !(before>0 && after>0 && Math.abs(after-before)===1)) return null;
  return {product_id:p.product_id,cart_id:p.cart_id,variant_id:p.variant_id,quantity_before:before,quantity_after:after,sequence:Number(p.sequence)};
}

export function localCheckoutProperties(p: Record<string, unknown> | undefined) {
  const count = (v: unknown) => typeof v === "string" && /^[1-9]\d{0,14}$/.test(v) ? Number(v) : 0;
  const lines = count(p?.line_count);
  const units = count(p?.unit_count);
  if (!lines || units < lines) return null;
  return {entry:"cart", line_count:lines, unit_count:units};
}
