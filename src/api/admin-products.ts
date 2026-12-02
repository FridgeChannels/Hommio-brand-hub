import type { IncomingMessage, ServerResponse } from "node:http";
import { openStoredProducts, refreshDtcProducts } from "../brand-console/admin-products.js";
import type { Channel } from "../hommio/brand-console.js";
import { AuthError } from "../lib/auth/errors.js";
import { loadProducts, loadTracking, freshWorkspace } from "./brand-store.js";
import { upsertProductRows } from "../repositories/hommio-brand.repo.js";
import { loadQuikrLibrary, storeQuikrDocument } from "./quikr-library.js";
import { errorJson, json, readJsonBody, toErrorMessage } from "./http.js";
import { getRequestCustomerId } from "./tenant-context.js";

function channelOf(value: unknown): Channel {
  return value === "amazon" ? "amazon" : "dtc";
}

function rejectsTrackingEdit(body: Record<string, unknown>): boolean {
  return body.action === "set-tracking" || "tag" in body || "utm" in body || "attribution" in body;
}

function productWrites(workspace: Awaited<ReturnType<typeof freshWorkspace>>, channel: Channel) {
  return workspace.products.filter((product) => product.channel === channel).map((product) => ({
    id: product.id,
    channel: product.channel,
    title: product.title,
    tags: product.tags,
    handle: product.handle,
    productType: product.productType,
    vendor: product.vendor,
    status: product.status,
    imageUrl: product.imageUrl,
    price: product.price,
    asin: product.asin,
    brand: product.brand,
    productTypes: product.productTypes,
    classifications: product.classifications,
    url: product.url ?? (product.channel === "dtc"
      ? `https://brand.example/products/${product.handle || product.id}`
      : `https://www.amazon.com/dp/${product.asin || product.id}`),
  }));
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

  try {
    const workspace = await freshWorkspace(customerId, loadProducts, loadTracking);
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
      const view = refreshDtcProducts(workspace);
      await upsertProductRows(customerId, productWrites(workspace, "dtc"));
      await loadQuikrLibrary(workspace, customerId);
      await storeQuikrDocument(workspace, customerId, "dtc");
      json(res, 200, view);
      return true;
    }
    errorJson(res, 405, "Method not allowed");
    return true;
  } catch (error) {
    errorJson(res, 400, toErrorMessage(error, "Request failed"));
    return true;
  }
}
