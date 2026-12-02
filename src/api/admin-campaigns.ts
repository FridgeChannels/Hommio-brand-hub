import { bindMembershipPremises } from "./membership-premises.js";
import { loadDimensionLibrary } from "./dimension-library.js";
import { loadQuikrLibrary, storeQuikrDocument } from "./quikr-library.js";
import type { IncomingMessage, ServerResponse } from "node:http";
import { audienceOptions, listCampaigns, saveCampaign } from "../brand-console/admin-campaigns.js";
import type { Channel } from "../hommio/brand-console.js";
import { AuthError } from "../lib/auth/errors.js";
import { freshWorkspace, loadCampaigns, loadAudienceBatches, loadPromotions, persistCampaign } from "./brand-store.js";
import { loadCouponCatalog } from "./coupon-catalog.js";
import { errorJson, json, readJsonBody, toErrorMessage } from "./http.js";
import { getRequestCustomerId } from "./tenant-context.js";

function channelOf(value: unknown): Channel {
  return value === "amazon" ? "amazon" : "dtc";
}

export async function handleAdminCampaignsApi(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string,
  url: URL,
): Promise<boolean> {
  if (!pathname.startsWith("/api/admin/campaigns")) return false;

  let customerId = 0;
  try {
    customerId = await getRequestCustomerId(req, res);
  } catch (error) {
    const status = error instanceof AuthError ? error.statusCode : 401;
    errorJson(res, status, toErrorMessage(error, "Unauthorized"));
    return true;
  }

  try {
    if (req.method === "GET" && pathname === "/api/admin/campaigns") {
      const channel = channelOf(url.searchParams.get("channel"));
      const workspace = await freshWorkspace(customerId, loadCampaigns);
      json(res, 200, { channel, campaigns: listCampaigns(workspace, channel) });
      return true;
    }
    const workspace = await freshWorkspace(customerId, loadAudienceBatches, loadDimensionLibrary,
      bindMembershipPremises, loadCouponCatalog, loadPromotions);
    if (req.method === "GET" && pathname === "/api/admin/campaigns/editor") {
      json(res, 200, audienceOptions(workspace, channelOf(url.searchParams.get("channel"))));
      return true;
    }
    if (req.method === "POST" && pathname === "/api/admin/campaigns") {
      const body = await readJsonBody<Record<string, unknown>>(req);
      const channel = channelOf(body.channel);
      await loadCampaigns(workspace, customerId);
      const campaign = saveCampaign(workspace, channel, body);
      const stored = await persistCampaign(customerId, workspace, campaign);
      await loadQuikrLibrary(workspace, customerId);
      await storeQuikrDocument(workspace, customerId, channel);
      json(res, 200, { channel, campaign: stored });
      return true;
    }
    errorJson(res, 404, "Not found");
    return true;
  } catch (error) {
    errorJson(res, 400, toErrorMessage(error, "Request failed"));
    return true;
  }
}
