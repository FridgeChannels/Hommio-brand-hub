import type { IncomingMessage, ServerResponse } from "node:http";
import { AuthError } from "../lib/auth/errors.js";
import type { DashboardChannel } from "../hommio/dashboard-facts.js";
import { readBrandDashboard, readLiveBrandDashboard, syncSampleDashboard } from "../services/dashboard-facts.service.js";
import { errorJson, json, readJsonBody, toErrorMessage } from "./http.js";
import { getRequestCustomerId } from "./tenant-context.js";

function channelOf(value: unknown): DashboardChannel {
  return value === "amazon" ? "amazon" : "dtc";
}

export async function handleAdminDashboardMetricsApi(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string,
  url: URL,
): Promise<boolean> {
  if (pathname !== "/api/admin/dashboard-metrics") return false;
  const live = url.searchParams.get("view") === "live-overview";
  if (live) res.setHeader("Cache-Control", "private, no-store");
  let customerId: number;
  try {
    customerId = await getRequestCustomerId(req, res);
  } catch (error) {
    const status = error instanceof AuthError ? error.statusCode : 401;
    errorJson(res, status, toErrorMessage(error, "Unauthorized"));
    return true;
  }
  try {
    if (live) {
      const days = url.searchParams.get("days");
      if (req.method !== "GET") errorJson(res, 405, "Method not allowed");
      else if (days !== null && !["7", "30", "90"].includes(days)) errorJson(res, 400, "Choose a valid reporting period.");
      else json(res, 200, await readLiveBrandDashboard(customerId, channelOf(url.searchParams.get("channel")), new Date(), days === null ? undefined : Number(days)));
      return true;
    }
    if (req.method === "POST") {
      const body = await readJsonBody<{ action?: string; version?: number }>(req);
      if (body.action !== "sync-sample") {
        errorJson(res, 400, "Unknown action");
        return true;
      }
      const version = body.version === 2 ? 2 : 1;
      await syncSampleDashboard(customerId, version);
    }
    if (req.method === "GET" || req.method === "POST") {
      const channel = channelOf(url.searchParams.get("channel"));
      json(res, 200, await readBrandDashboard(customerId, channel));
      return true;
    }
    errorJson(res, 405, "Method not allowed");
    return true;
  } catch (error) {
    if (live) errorJson(res, 503, "Could not read Analytics from the database.");
    else errorJson(res, 400, toErrorMessage(error, "Failed to read dashboard metrics"));
    return true;
  }
}
