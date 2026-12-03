import { handleLiveCoupons } from "./admin-coupons-live.js";
import type { IncomingMessage, ServerResponse } from "node:http";
import { configureCoupon, couponSourceFor, openCoupons, type CouponSettings } from "../brand-console/admin-coupons.js";
import { createWorkspace } from "../brand-console/workflows.js";
import type { Channel } from "../hommio/brand-console.js";
import { AuthError } from "../lib/auth/errors.js";
import { errorJson, json, readJsonBody, toErrorMessage } from "./http.js";
import { assertRequestCanWriteConfig, getRequestCustomerId, requireCurrentCustomer } from "./tenant-context.js";
import { readWalletSettings, saveWalletSettings } from "../repositories/wallet-settings.repo.js";
import { loadTokiStatus } from "./membership-premises.js";
import { loadCouponCatalog, storeCouponSync, storeCouponUnlock } from "./coupon-catalog.js";
import { loadQuikrLibrary, storeQuikrDocument } from "./quikr-library.js";

function channelOf(value: unknown): Channel {
  return value === "amazon" ? "amazon" : "dtc";
}

function settingsFrom(body: Record<string, unknown>): CouponSettings {
  const id = body.id;
  if (typeof id !== "string" || !id) throw new Error("Coupon is not on this channel");
  if (typeof body.enabled !== "boolean") throw new Error("Enabled must be true or false");
  if (typeof body.stock !== "number" || typeof body.points !== "number") {
    throw new Error("Stock and points must be whole numbers");
  }
  return { id, enabled: body.enabled, stock: body.stock, points: body.points };
}

export async function handleAdminCouponsApi(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string,
  url: URL,
): Promise<boolean> {
  if (pathname !== "/api/admin/coupons" && !pathname.startsWith("/api/admin/coupons/")) return false;

  if (url.searchParams.get("view") === "live") {
    await handleLiveCoupons(req, res, pathname, url);
    return true;
  }

  if (pathname === "/api/admin/coupons/wallet-settings") {
    res.setHeader("Cache-Control", "private, no-store");
    try {
      const { customer } = await requireCurrentCustomer(req, res);
      const customerId = Number(customer.id);
      const canEdit = [1, 3].includes(Number(customer.status));
      if (req.method === "GET") {
        json(res, 200, { ...await readWalletSettings(customerId), canEdit });
      } else if (req.method === "PUT" && canEdit) {
        const input = await readJsonBody<Record<string, unknown>>(req);
        json(res, 200, { ...await saveWalletSettings(customerId, input), canEdit });
      } else if (req.method === "PUT") {
        errorJson(res, 403, "This account is read-only");
      } else {
        errorJson(res, 405, "Method not allowed");
      }
    } catch (error) {
      errorJson(res, error instanceof AuthError ? error.statusCode : 400, toErrorMessage(error, "Could not load wallet settings"));
    }
    return true;
  }

  let customerId = 0;
  try {
    customerId = await getRequestCustomerId(req, res);
  } catch (error) {
    const status = error instanceof AuthError ? error.statusCode : 401;
    errorJson(res, status, toErrorMessage(error, "Unauthorized"));
    return true;
  }

  try {
    const workspace = createWorkspace();
    await Promise.all([loadTokiStatus(workspace, customerId), loadCouponCatalog(workspace, customerId)]);
    if (req.method === "GET" && pathname === "/api/admin/coupons") {
      json(res, 200, openCoupons(workspace, channelOf(url.searchParams.get("channel"))));
      return true;
    }
    if (req.method === "POST" && pathname === "/api/admin/coupons") {
      await assertRequestCanWriteConfig(req, res);
      const body = await readJsonBody<Record<string, unknown>>(req);
      const channel = channelOf(body.channel ?? url.searchParams.get("channel"));
      if (body.action === "sync") {
        await storeCouponSync(customerId, couponSourceFor(workspace, channel));
        await loadQuikrLibrary(workspace, customerId);
        await storeQuikrDocument(workspace, customerId, channel);
        json(res, 200, openCoupons(workspace, channel));
        return true;
      }
      if (body.action !== "save") {
        errorJson(res, 400, "Unknown action");
        return true;
      }
      const settings = settingsFrom(body);
      configureCoupon(workspace, channel, settings);
      await storeCouponUnlock(customerId, settings.id, settings.enabled, settings.stock, settings.points);
      await loadQuikrLibrary(workspace, customerId);
      await storeQuikrDocument(workspace, customerId, channel);
      json(res, 200, openCoupons(workspace, channel));
      return true;
    }
    errorJson(res, 405, "Method not allowed");
    return true;
  } catch (error) {
    errorJson(res, error instanceof AuthError ? error.statusCode : 400, toErrorMessage(error, "Request failed"));
    return true;
  }
}
