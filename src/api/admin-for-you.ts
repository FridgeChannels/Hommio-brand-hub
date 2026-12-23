import type { IncomingMessage, ServerResponse } from "node:http";
import { ShopifyAdminAuthorizationError } from "../clients/shopify.client.js";
import { getSupabase } from "../clients/supabase.client.js";
import {
  getRequestCustomerId,
  assertRequestCanWriteConfig,
} from "./tenant-context.js";
import { errorJson, json, readJsonBody } from "./http.js";
import { AuthError } from "../lib/auth/errors.js";
import { shopifyCatalogSource } from "../repositories/shopify-catalog.js";
import { collectionGid, readShopifyCollectionMembers, readShopifyCollectionOptions } from "../repositories/shopify-collections.js";
import { displayPrice } from "./for-you-data.js";
import { cardOutboundPolicy, publicUrl } from "./card-outbound.js";
import { activeShopDomain, destinationIssue } from "./purchase-destination.js";
import { isUuid, listActiveCatalogProducts } from "../repositories/hommio-brand.repo.js";

export async function adminForYou(
  req: IncomingMessage,
  res: ServerResponse,
  url: URL,
) {
  try {
    res.setHeader("Cache-Control", "private, no-store");
    if (req.method === "POST") await assertRequestCanWriteConfig(req, res);
    const brand = await getRequestCustomerId(req, res);
    const channel = url.searchParams.get("channel");
    if (channel !== "dtc" && channel !== "amazon") {
      errorJson(res, 400, "Select a channel.");
      return;
    }
    const productsOnly = url.searchParams.get("view") === "products";
    const db = getSupabase();
    if (productsOnly && channel === "dtc") {
      await dtcProductSettings(req, res, url, brand);
      return;
    }
    if (req.method === "GET") {
      const [products, selected, owner] = await Promise.all([
        db
          .from("hommio_product")
          .select("id,title,status")
          .eq("customer_id", brand)
          .eq("channel", channel)
          .order("title")
          .order("id"),
        db
          .from("hommio_product_list_item")
          .select("product_id")
          .eq("customer_id", brand)
          .eq("channel", channel)
          .order("position"),
        productsOnly ? null : db
          .from("hommio_channel_content")
          .select("id")
          .eq("customer_id", brand)
          .eq("channel", channel)
          .maybeSingle(),
      ]);
      if (products.error || selected.error || owner?.error)
        throw products.error ?? selected.error ?? owner?.error;
      const items = {
        products: productsOnly ? products.data : products.data?.map(({ id, title }) => ({ id, title })),
        selected: selected.data?.map((p) => p.product_id),
      };
      if (productsOnly) {
        json(res, 200, items);
        return;
      }
      const banner = owner?.data
        ? await db
            .from("hommio_content_block")
            .select("payload")
            .eq("owner_id", owner.data.id)
            .eq("customer_id", brand)
            .eq("owner_type", "default")
            .eq("block_type", "hero")
            .maybeSingle()
        : null;
      if (banner?.error) throw banner.error;
      json(res, 200, {
        ...items,
        banner: banner?.data?.payload ?? null,
      });
      return;
    }
    if (req.method === "POST") {
      const { selected, banner } = await readJsonBody<{
        selected?: unknown;
        banner?: Record<string, unknown> | null;
      }>(req);
      if (
        !Array.isArray(selected) ||
        selected.length > 100 ||
        selected.some((id) => !isUuid(id)) ||
        new Set(selected).size !== selected.length
      ) {
        errorJson(res, 400, "Invalid product list.");
        return;
      }
      if (
        !productsOnly && banner &&
        (typeof banner.title !== "string" ||
          banner.title.length > 240 ||
          [banner.url, banner.imageUrl].some(
            (v) => v && (typeof v !== "string" || !/^https:\/\//i.test(v)),
          ) ||
          (banner.background &&
            !/^#[\da-f]{6}$/i.test(String(banner.background))))
      ) {
        errorJson(res, 400, "Invalid banner.");
        return;
      }
      if (channel === "dtc" && (selected.length || banner?.url)) {
        const [policy, products] = await Promise.all([
          cardOutboundPolicy({customer_id:brand,channel}), listActiveCatalogProducts(brand, channel, selected),
        ]);
        if (products.length !== selected.length) return errorJson(res, 400, "Choose active products from this store.");
        for (const target of [...products, ...(banner?.url ? [{title:"Banner",url:banner.url}] : [])]) {
          const {linkIssue} = policy.inspect(target.url);
          if (linkIssue) return errorJson(res, 400, String(target.title) + " — " + destinationIssue(linkIssue));
        }
      }
      const list = {
        p_customer: brand,
        p_channel: channel,
        p_products: selected,
      };
      const { error } = productsOnly
        ? await db.rpc("hommio_publish_products", list)
        : await db.rpc("hommio_publish_home_config", { ...list, p_banner: banner ?? null });
      if (error) {
        errorJson(res, 400, "Some products are unavailable in this catalog.");
        return;
      }
      json(res, 200, { selected });
      return;
    }
    errorJson(res, 405, "Method not allowed.");
  } catch (e) {
    if (e instanceof ShopifyAdminAuthorizationError) {
      return json(res, 502, { error: e.message, reconnectRequired: true });
    }
    if (url.searchParams.get("options") === "collections" && !(e instanceof AuthError)) {
      console.warn("[for-you] Could not read Shopify collection options", e);
      return errorJson(res, 502, "Could not load Shopify collections. Check the Shopify connection and try again.");
    }
    errorJson(
      res,
      e instanceof AuthError ? e.statusCode : 503,
      "Could not access this product list.",
    );
  }
}

const missingFunction = (code: string) => code === "PGRST202" || code === "42883";
async function dtcProductSettings(req: IncomingMessage, res: ServerResponse, url: URL, brand: number) {
  const db = getSupabase();
  const preview = req.method === "GET" && url.searchParams.has("previewCollection");
  if (req.method === "GET" && !preview) {
    if (url.searchParams.get("options") === "collections") {
      const source = await shopifyCatalogSource(brand);
      if (!source) return json(res, 200, { connected: false, options: [] });
      const collections = await readShopifyCollectionOptions(source);
      const snapshots = await readShopifyCollectionMembers(source, collections.map(({ id }) => id));
      const { data: options, error } = await db.rpc("hommio_for_you_selectable_collections", {
        p_customer: brand, p_shop: source.shop_domain.toLowerCase(), p_groups: snapshots,
      });
      if (error) throw error;
      // A reconnect can finish while Shopify is paging through the prior shop.
      const current = await shopifyCatalogSource(brand);
      if (!current || source.shop_domain !== current.shop_domain || source.updated_at !== current.updated_at) {
        return errorJson(res, 409, "The Shopify connection changed. Reload and try again.");
      }
      return json(res, 200, { connected: true, options });
    }
    const result = await db.rpc("hommio_read_dtc_collection_picker", { p_customer: brand });
    if (!result.error) return json(res, 200, result.data);
    if (missingFunction(result.error.code)) return json(res, 200, { unavailable: true });
    throw result.error;
  }

  if (!preview && req.method !== "POST") return errorJson(res, 405, "Method not allowed.");
  if (!preview && (req.headers["sec-fetch-site"] === "cross-site" || req.headers["content-type"]?.split(";")[0] !== "application/json")) {
    return errorJson(res, 403, "Same-origin JSON request required.");
  }
  const { rule, collectionId, revision = null } = preview
    ? { rule: undefined, collectionId: url.searchParams.get("previewCollection"), revision: url.searchParams.get("revision") }
    : await readJsonBody<{
    rule?: unknown; collectionId?: unknown; revision?: unknown;
  }>(req);
  if (revision !== null && (typeof revision !== "string" || !isUuid(revision))) {
    return errorJson(res, 400, "Invalid product list revision.");
  }
  if (rule !== undefined || typeof collectionId !== "string" || !collectionGid.test(collectionId)) {
    return errorJson(res, 400, "Choose one Shopify collection.");
  }
  const selection = { p_customer: brand, p_collection: collectionId, p_revision: revision };
  const [stored, policy, domain, exclusions] = await Promise.all([
    db.from("hommio_dtc_collection_settings").select("shop_domain,groups,revision").eq("customer_id", brand).maybeSingle(),
    cardOutboundPolicy({customer_id:brand,channel:"dtc"}), activeShopDomain(brand),
    preview ? db.from("hommio_dtc_collection_exclusion").select("shop_domain,collection_id")
      .eq("customer_id",brand).eq("collection_id",collectionId) : null,
  ]);
  if (stored.error) throw stored.error;
  if (!domain) return errorJson(res, 409, "Connect Shopify to load this collection.");
  const current = stored.data?.shop_domain === domain ? stored.data : null;
  if ((current?.revision ?? null) !== revision) return errorJson(res, 409, "Collection settings changed. Reload and try again.");
  const cached = current?.groups?.find((entry: {id:string}) => entry.id === collectionId);
  if (exclusions?.error) throw exclusions.error;
  const hidden = (title:string) => !title?.trim() || /\(Mock\)\s*$/i.test(title);
  if (preview && (exclusions?.data?.some(row=>row.shop_domain===domain) || (cached && hidden(cached.title)))) {
    return errorJson(res, 409, "This collection is unavailable in the connected store.");
  }
  let members: string[] | undefined = cached?.productIds;
  let snapshotParams = {};
  if (!members) {
    const shop = await shopifyCatalogSource(brand);
    if (!shop || shop.shop_domain.toLowerCase() !== domain) return errorJson(res, 409, "Reconnect Shopify and try again.");
    const [snapshot] = await readShopifyCollectionMembers(shop, [collectionId]);
    if (!snapshot?.title || hidden(snapshot.title)) return errorJson(res, 409, "This collection is unavailable in the connected store.");
    members = snapshot.productIds;
    snapshotParams = {p_snapshot:snapshot, p_shop:domain, p_connection_updated_at:shop.updated_at};
  }
  // Match the published collection's active, same-store members. Keep GID filters below URL limits.
  const products = new Map<string, {id:string;title:string;price:string|null;imageUrl:string|null;url:string|null;packSize:number|null}>();
  for (let offset = 0; offset < members.length; offset += 80) {
    const {data, error} = await db.from("hommio_product").select("id,external_id,title,url,price,image_url,shopify_pack_size")
      .eq("customer_id",brand).eq("channel","dtc").like("quikr_source","https://" + domain + "/%")
      .or("status.is.null,status.not.in.(draft,archived,unlisted)").in("external_id",members.slice(offset,offset+80));
    if (error) throw error;
    for (const product of data ?? []) {
      const {linkIssue,cardUrl} = policy.inspect(product.url);
      if (!preview && linkIssue) return errorJson(res, 400, product.title + " — " + destinationIssue(linkIssue));
      products.set(product.external_id, {id:product.id,title:product.title,
        price:displayPrice(product.price == null ? null : String(product.price)),
        imageUrl:publicUrl(product.image_url), packSize:product.shopify_pack_size, url:cardUrl});
    }
  }
  if (preview) return json(res, 200, {products:members.map(id=>products.get(id)).filter(Boolean)});
  if (!products.size) return errorJson(res, 409, "This collection has no active synced products.");
  const result = await db.rpc("hommio_choose_dtc_collection", {...selection,...snapshotParams});
  if (result.error && missingFunction(result.error.code)) {
    return errorJson(res, 503, "Collection selection is unavailable. Try again once setup has finished.");
  }
  if (result.error?.code === "40001") return errorJson(res, 409, "Settings or the Shopify connection changed. Reload and try again.");
  if (result.error?.code === "22023") return errorJson(res, 409, "Connect Shopify to use this collection.");
  if (result.error?.code === "23514") return errorJson(res, 409, "This collection is unavailable or has no synced products.");
  if (result.error) throw result.error;
  return json(res, 200, result.data);
}
