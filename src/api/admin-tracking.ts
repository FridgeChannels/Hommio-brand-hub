import type { IncomingMessage, ServerResponse } from "node:http";
import { openTracking } from "../brand-console/admin-tracking.js";
import { getSupabase } from "../clients/supabase.client.js";
import type { Channel } from "../hommio/brand-console.js";
import { AuthError } from "../lib/auth/errors.js";
import { loadTracking, freshWorkspace } from "./brand-store.js";
import { configuredTrackingValue } from "./card-outbound.js";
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
  res.setHeader("Cache-Control", "private, no-store");

  let customerId = 0;
  try {
    customerId = await getRequestCustomerId(req, res);
  } catch (error) {
    const status = error instanceof AuthError ? error.statusCode : 401;
    errorJson(res, status, toErrorMessage(error, "Unauthorized"));
    return true;
  }

  try {
    if (req.method !== "GET") {
      errorJson(res, 405, "Method not allowed");
      return true;
    }
    const channel = channelOf(url.searchParams.get("channel"));
    if (url.searchParams.get("view") === "configuration") {
      const { data, error } = await getSupabase().from("hommio_tracking").select("tag")
        .eq("customer_id", customerId).eq("channel", channel).maybeSingle();
      if (error) {
        errorJson(res, 503, "Couldn’t load tracking settings. Try again.");
        return true;
      }
      json(res, 200, {
        channel,
        label: channel === "amazon" ? "Attribution tag" : "UTM",
        value: configuredTrackingValue(channel, data?.tag),
        editable: false,
      });
      return true;
    }
    const workspace = await freshWorkspace(customerId, loadTracking);
    json(res, 200, openTracking(workspace, channel));
    return true;
  } catch (error) {
    errorJson(res, 400, toErrorMessage(error, "Request failed"));
    return true;
  }
}
