import type { IncomingMessage, ServerResponse } from "node:http";
import { openTracking } from "../brand-console/admin-tracking.js";
import type { Channel } from "../hommio/brand-console.js";
import { AuthError } from "../lib/auth/errors.js";
import { loadTracking, freshWorkspace } from "./brand-store.js";
import { errorJson, json, toErrorMessage } from "./http.js";
import { getRequestCustomerId } from "./tenant-context.js";

function channelOf(value: unknown): Channel {
  return value === "amazon" ? "amazon" : "dtc";
}

export async function handleAdminTrackingApi(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string,
  url: URL,
): Promise<boolean> {
  if (pathname !== "/api/admin/tracking") return false;

  let customerId = 0;
  try {
    customerId = await getRequestCustomerId(req, res);
  } catch (error) {
    const status = error instanceof AuthError ? error.statusCode : 401;
    errorJson(res, status, toErrorMessage(error, "Unauthorized"));
    return true;
  }

  try {
    const workspace = await freshWorkspace(customerId, loadTracking);
    if (req.method === "GET") {
      json(res, 200, openTracking(workspace, channelOf(url.searchParams.get("channel"))));
      return true;
    }
    errorJson(res, 405, "Method not allowed");
    return true;
  } catch (error) {
    errorJson(res, 400, toErrorMessage(error, "Request failed"));
    return true;
  }
}
