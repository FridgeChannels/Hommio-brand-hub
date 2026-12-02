import type { IncomingMessage, ServerResponse } from "node:http";
import { configureCoupon, couponSourceFor, openCoupons, type CouponSettings } from "../brand-console/admin-coupons.js";
import { createWorkspace, type Workspace } from "../brand-console/workflows.js";
import type { Channel } from "../hommio/brand-console.js";
import { AuthError } from "../lib/auth/errors.js";
import { errorJson, json, readJsonBody, toErrorMessage } from "./http.js";
import { getRequestCustomerId } from "./tenant-context.js";
import { bindMembershipPremises } from "./membership-premises.js";
import { loadCouponCatalog, storeCouponSync, storeCouponUnlock } from "./coupon-catalog.js";
import { loadQuikrLibrary, storeQuikrDocument } from "./quikr-library.js";

let workspace: Workspace = createWorkspace();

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

  let customerId = 0;
  try {
    customerId = await getRequestCustomerId(req, res);
  } catch (error) {
    const status = error instanceof AuthError ? error.statusCode : 401;
    errorJson(res, status, toErrorMessage(error, "Unauthorized"));
    return true;
  }

  try {
    await bindMembershipPremises(workspace, customerId);
    await loadCouponCatalog(workspace, customerId);
    if (req.method === "GET" && pathname === "/api/admin/coupons") {
      json(res, 200, openCoupons(workspace, channelOf(url.searchParams.get("channel"))));
      return true;
    }
    if (req.method === "POST" && pathname === "/api/admin/coupons") {
      const body = await readJsonBody<Record<string, unknown>>(req);
      const channel = channelOf(body.channel ?? url.searchParams.get("channel"));
      if (body.action === "sync") {
        await storeCouponSync(customerId, couponSourceFor(workspace, channel));
        await loadCouponCatalog(workspace, customerId);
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
      await loadCouponCatalog(workspace, customerId);
      await loadQuikrLibrary(workspace, customerId);
      await storeQuikrDocument(workspace, customerId, channel);
      json(res, 200, openCoupons(workspace, channel));
      return true;
    }
    errorJson(res, 405, "Method not allowed");
    return true;
  } catch (error) {
    errorJson(res, 400, toErrorMessage(error, "Request failed"));
    return true;
  }
}
