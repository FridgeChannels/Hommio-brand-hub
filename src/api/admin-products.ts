import type { IncomingMessage, ServerResponse } from "node:http";
import { openStoredProducts } from "../brand-console/admin-products.js";
import { getSupabase } from "../clients/supabase.client.js";
import { readShopifyCatalog, shopifyCatalogSource } from "../repositories/shopify-catalog.js";
import { readShopifyCatalogNotice, refreshShopifyFeaturedProducts } from "../repositories/shopify-catalog-sync.repo.js";
import { cardMediaUrl, publicUrl } from "./card-outbound.js";
import { localQuikrTraceEnabled } from "./local-quikr-trace.js";
import { shopifyCatalogRow } from "../repositories/shopify-catalog-rows.js";
import type { Channel } from "../hommio/brand-console.js";
import { AuthError } from "../lib/auth/errors.js";
import { loadTracking, freshWorkspace, readProducts } from "./brand-store.js";
import { upsertProductRows } from "../repositories/hommio-brand.repo.js";
import { connectAmazonCatalog, listAmazonCatalogSources, syncAmazonCatalog } from "../services/amazon-catalog.service.js";
import { errorJson, json, readJsonBody, toErrorMessage } from "./http.js";
import { setupAttempt } from "./setup-checklist-live.js";
import { assertRequestCanWriteConfig, getRequestCustomerId } from "./tenant-context.js";

function channelOf(value: unknown): Channel {
  return value === "amazon" ? "amazon" : "dtc";
}

function rejectsTrackingEdit(body: Record<string, unknown>): boolean {
  return body.action === "set-tracking" || "tag" in body || "utm" in body || "attribution" in body;
}

type ShopifyProducts = Awaited<ReturnType<typeof readShopifyCatalog>>["products"];

function importableProducts(products: ShopifyProducts): ShopifyProducts {
  return products.filter(product => product.status !== "draft");
}

async function saveCatalog(customerId: number, products: ShopifyProducts, binding: Awaited<ReturnType<typeof readShopifyCatalog>>["binding"]) {
  const count = products.length;
  if (!count) return { count: 0, added: 0, updated: 0 };
  if (localQuikrTraceEnabled()) {
    const { data, error } = await getSupabase().rpc("hommio_import_shopify_catalog", {
      p_customer: customerId, p_shop: binding.shop, p_binding_updated_at: binding.updatedAt,
      p_products: products.map(shopifyCatalogRow),
    });
    if (error) throw new Error(error.message);
    return data as { count: number; added: number; updated: number };
  }
  const current = new Map((await readProducts(customerId, "dtc")).map(product => [product.id, product]));
  const now = new Date().toISOString();
  let updated = 0;
  await upsertProductRows(customerId, products.map(product => {
    const previous = current.get(product.id);
    if (previous && previous.status !== "draft") updated++;
    return {
      ...product,
      tags: previous?.tags ?? product.tags,
      url: previous?.url ?? product.url,
      shopifySourceFields: { url: product.url },
      asin: null, brand: null, productTypes: [], classifications: [],
      catalogSavedAt: now,
    };
  }));
  await refreshShopifyFeaturedProducts(customerId, products);
  const result = { count, added: count - updated, updated };
  if (!binding) return result;
  // Products are already committed. A receipt failure must not invite a second import.
  try {
    const { data, error } = await getSupabase().rpc("hommio_record_shopify_catalog_import", {
      p_customer: customerId, p_shop: binding.shop, p_binding_updated_at: binding.updatedAt,
      p_added: result.added, p_updated: result.updated,
    });
    if (!error && typeof data === "string") return { ...result, finishedAt: data };
  } catch {
    // Surface the partial result even if the database transport failed.
  }
  return { ...result, syncRecordFailed: true };
}

const initialCatalogSyncs = new Map<number, number>();

export async function syncAuthorizedShopifyCatalog(customerId: number, expectedShop: string) {
  initialCatalogSyncs.set(customerId, (initialCatalogSyncs.get(customerId) ?? 0) + 1);
  try {
    const catalog = await readShopifyCatalog(customerId);
    const products = importableProducts(catalog.products);
    if (!products.length) return 0;
    const current = await shopifyCatalogSource(customerId);
    if (current?.shop_domain !== expectedShop || products.some(product => new URL(product.quikrSource).hostname !== expectedShop))
      throw new Error("The authorized Shopify store changed during product sync.");
    return (await saveCatalog(customerId, products, catalog.binding)).count;
  } finally {
    const remaining = initialCatalogSyncs.get(customerId)! - 1;
    if (remaining) initialCatalogSyncs.set(customerId, remaining);
    else initialCatalogSyncs.delete(customerId);
  }
}

export async function handleAdminProductsApi(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string,
  url: URL,
): Promise<boolean> {
  if (pathname !== "/api/admin/products") return false;

  let customerId = 0;
  try {
    customerId = await getRequestCustomerId(req, res);
  } catch (error) {
    const status = error instanceof AuthError ? error.statusCode : 401;
    errorJson(res, status, toErrorMessage(error, "Unauthorized"));
    return true;
  }

  let finishAttempt: Awaited<ReturnType<typeof setupAttempt>> = null;
  try {
    if (url.searchParams.get("view") === "amazon-sources" && url.searchParams.get("channel") === "amazon") {
      if (req.method !== "GET") {
        errorJson(res, 405, "Method not allowed");
        return true;
      }
      res.setHeader("Cache-Control", "private, no-store");
      json(res, 200, { accounts: await listAmazonCatalogSources(customerId) });
      return true;
    }
    if (url.searchParams.get("view") === "daily-sync") {
      if (req.method !== "GET" || url.searchParams.get("channel") !== "dtc") {
        errorJson(res, 405, "Method not allowed");
        return true;
      }
      res.setHeader("Cache-Control", "private, no-store");
      json(res, 200, { dailySyncNotice: await readShopifyCatalogNotice(customerId) });
      return true;
    }
    if (url.searchParams.get("view") === "catalog") {
      const channel = channelOf(url.searchParams.get("channel"));
      if (req.method === "GET") {
        // Capture before reading rows so a sync that commits during this read
        // still prompts the browser to read the completed directory again.
        const initialSyncPending = channel === "dtc" && initialCatalogSyncs.has(customerId);
        const products = await readProducts(customerId, channel, true);
        json(res, 200, { channel, ...(initialSyncPending && { initialSyncPending }), products: products.map(product => ({
          ...product, url: publicUrl(product.url), imageUrl: cardMediaUrl(product.imageUrl),
        })) });
        return true;
      }
      if (req.method === "POST") {
        if (req.headers["sec-fetch-site"] === "cross-site" || req.headers["content-type"]?.split(";")[0] !== "application/json") {
          errorJson(res, 403, "Same-origin JSON request required.");
          return true;
        }
        const body = await readJsonBody<Record<string, unknown>>(req, channel === "amazon" ? 16_384 : undefined);
        if (channel === "amazon" && (body.action === "amazon-connect" || body.action === "amazon-sync")) {
          await assertRequestCanWriteConfig(req, res, body.action === "amazon-connect" ? "admin" : "operations");
          const { accountId, clientId, clientSecret, refreshToken, brand } = body;
          if (body.action === "amazon-sync") finishAttempt = await setupAttempt(req, res, customerId, channel, "products");
          const result = body.action === "amazon-connect"
            ? await connectAmazonCatalog(customerId, accountId, { clientId, clientSecret, refreshToken, brand })
            : await syncAmazonCatalog(customerId, accountId);
          await finishAttempt?.("succeeded");
          json(res, 200, result);
          return true;
        }
        if (channel !== "dtc") {
          errorJson(res, 405, "Method not allowed");
          return true;
        }
        if (body.action === "source") {
          const [source, storefront] = await Promise.all([
            shopifyCatalogSource(customerId),
            getSupabase().from("hommio_channel_content").select("storefront_shop_domain,storefront_origin")
              .eq("customer_id", customerId).eq("channel", "dtc").maybeSingle(),
          ]);
          const shopDomain = source?.shop_domain ?? null;
          const storefrontUrl = shopDomain && storefront.data?.storefront_shop_domain === shopDomain
            ? publicUrl(storefront.data.storefront_origin) : null;
          json(res, 200, {
            shop: source?.shop_name || shopDomain,
            shopDomain,
            storefrontDomain: storefrontUrl ? new URL(storefrontUrl).hostname : null,
          });
          return true;
        }
        await assertRequestCanWriteConfig(req, res);
        if (body.action === "preview" || body.action === "import") {
          if (body.action === "import") finishAttempt = await setupAttempt(req, res, customerId, channel, "products");
          const catalog = await readShopifyCatalog(customerId);
          if (body.action === "preview") {
            json(res, 200, { products: catalog.products, revision: catalog.revision });
            return true;
          }
          if (catalog.revision !== body.revision) throw new Error("The Shopify catalog changed. Review it again before importing.");
          const selection = body.productIds;
          const products = selection === undefined ? importableProducts(catalog.products) : catalog.products.filter(product =>
            Array.isArray(selection) && selection.includes(product.id));
          if (selection !== undefined && (!Array.isArray(selection) || !products.length || products.length !== selection.length)) {
            throw new Error("Select products from the current Shopify preview.");
          }
          if (products.some(product => product.status === "draft")) {
            throw new Error("Draft Shopify products cannot be imported.");
          }
          const result = await saveCatalog(customerId, products, catalog.binding);
          await finishAttempt?.("succeeded");
          json(res, 200, result);
          return true;
        }
        if (body.action === "edit") {
          const title = typeof body.title === "string" && body.title.trim();
          const productId = typeof body.id === "string" && body.id.trim();
          const destination = publicUrl(body.url);
          if (!title || !productId || !Array.isArray(body.tags) || body.tags.some(tag => typeof tag !== "string"))
            throw new Error("Enter the product name and tags.");
          if (body.url !== undefined && !destination) throw new Error("Enter a valid HTTPS destination.");
          if (localQuikrTraceEnabled()) {
            const ref = body.editRef as Record<string, unknown> | undefined;
            if (!ref || typeof ref.rowId !== "string" || typeof ref.version !== "string") {
              errorJson(res, 409, "Reopen the product before saving.");
              return true;
            }
            const { data, error } = await getSupabase().rpc("hommio_edit_dtc_catalog_product", {
              p_customer: customerId, p_external: productId, p_id: ref.rowId, p_version: ref.version,
              p_shop: ref.shop, p_binding: ref.binding, p_title: title, p_tags: body.tags, p_url: destination || null,
            });
            if (error?.code === "P0002") errorJson(res, 409, error.message);
            else if (error) throw new Error(error.message);
            else json(res, 200, { id: data });
            return true;
          }
          const { data, error } = await getSupabase().from("hommio_product")
            .update({ title, tags: body.tags, ...(destination && {url:destination}), catalog_saved_at: new Date().toISOString() })
            .eq("customer_id", customerId).eq("channel", channel).eq("external_id", productId).select("id").maybeSingle();
          if (error) throw error;
          if (!data) throw new Error("Product does not belong to this channel.");
          await refreshShopifyFeaturedProducts(customerId, []);
          json(res, 200, { id: data.id });
          return true;
        }
      }
      errorJson(res, 405, "Method not allowed");
      return true;
    }
    const workspace = await freshWorkspace(customerId, loadTracking, async (workspace, id) => {
      workspace.products = await readProducts(id);
    });
    if (req.method === "GET") {
      json(res, 200, openStoredProducts(workspace, channelOf(url.searchParams.get("channel"))));
      return true;
    }
    if (req.method === "POST") {
      const body = await readJsonBody<Record<string, unknown>>(req);
      const channel = channelOf(body.channel ?? url.searchParams.get("channel"));
      if (rejectsTrackingEdit(body)) {
        errorJson(res, 400, "Tracking is not edited from Products");
        return true;
      }
      if (body.action !== "refresh") {
        errorJson(res, 400, "Unknown action");
        return true;
      }
      if (channel !== "dtc") {
        errorJson(res, 400, "Amazon products come from authorized product info");
        return true;
      }
      if (req.headers["sec-fetch-site"] === "cross-site" || req.headers["content-type"]?.split(";")[0] !== "application/json") {
        errorJson(res, 403, "Same-origin JSON request required.");
        return true;
      }
      await assertRequestCanWriteConfig(req, res);
      const catalog = await readShopifyCatalog(customerId);
      await saveCatalog(customerId, importableProducts(catalog.products), catalog.binding);
      workspace.products = await readProducts(customerId);
      json(res, 200, openStoredProducts(workspace, channel));
      return true;
    }
    errorJson(res, 405, "Method not allowed");
    return true;
  } catch (error) {
    await finishAttempt?.("failed").catch(() => {});
    if (req.method === "GET" && url.searchParams.get("view") === "catalog" && !(error instanceof AuthError)) {
      errorJson(res, 503, "Could not read the product catalog. Try again.");
      return true;
    }
    errorJson(res, error instanceof AuthError ? error.statusCode : 400, toErrorMessage(error, "Request failed"));
    return true;
  }
}
