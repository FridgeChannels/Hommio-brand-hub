import type { IncomingMessage, ServerResponse } from "node:http";
import { getSupabase } from "../clients/supabase.client.js";
import { AuthError } from "../lib/auth/errors.js";
import { intelligenceEnvironment, pilotWorkspaceEnabled, readFirstProfile } from "./intelligence-pilot.js";
import { cardGroups } from "./card-groups.js";
import { listProductDemand } from "./list-product-demand.js";
import { isUuid } from "../repositories/hommio-brand.repo.js";
import { brandChannels } from "./brand-channel.js";
import { errorJson, json } from "./http.js";
import { localQuikrTraceEnabled } from "./local-quikr-trace.js";
import { requireCurrentCustomer } from "./tenant-context.js";

export async function handleIntelligenceEvidence(req: IncomingMessage, res: ServerResponse, url: URL) {
  res.setHeader("Cache-Control", "private, no-store");
  const profile = url.pathname === "/api/admin/intelligence/profile";
  const demand = url.pathname === "/api/admin/intelligence/list-demand";
  const groups = url.pathname === "/api/admin/intelligence/card-groups";
  if ((profile || groups) ? !intelligenceEnvironment() : !localQuikrTraceEnabled()) return errorJson(res,404,"Not found.");
  if (req.method !== "GET" && !((demand || groups) && req.method === "POST")) {
    res.setHeader("Allow", (demand || groups) ? "GET, POST" : "GET");
    return errorJson(res, 405, "Read only.");
  }
  try {
    const { customer, authUser } = await requireCurrentCustomer(req, res);
    if (Number(customer.status) !== 1 || customer.auth_user_id !== authUser.id ||
        !brandChannels(customer.product_line).includes("dtc")) {
      return errorJson(res, 403, "This brand account cannot view card evidence.");
    }
    if ((profile || groups) && !pilotWorkspaceEnabled(customer.id)) return errorJson(res,404,"Not found.");
    if (profile) return await readFirstProfile(res,url,customer.id);
    if (groups) return await cardGroups(req,res,url,customer.id);
    if (demand) return await listProductDemand(req,res,url,customer.id,authUser.id);
    const params = url.searchParams;
    const channel = params.get("channel"), subject = params.get("subjectRef"), sn = params.get("cardSn"), asOf = params.get("asOf");
    const keys = [...params.keys()];
    const view = params.get("view") ?? "list";
    if (view === "opens") {
      if (channel !== "dtc" || (sn !== null && (!sn.trim() || sn.length > 160)) ||
          new Set(keys).size !== keys.length || keys.some(k => !["view","channel","cardSn"].includes(k))) {
        return errorJson(res,400,"Choose the DTC channel and a valid card.");
      }
      const {data,error} = await getSupabase().rpc("hommio_open_source_report",{
        p_customer:customer.id,p_channel:channel,p_sn:sn,
      });
      if (error) return errorJson(res,503,"Card open report unavailable.");
      return data ? json(res,200,data) : errorJson(res,404,"Card unavailable.");
    }
    if (view === "orders") {
      const shop = params.get("shop"), order = params.get("orderRef");
      if (channel !== "dtc" || !shop || !/^[a-z0-9][a-z0-9-]{0,62}\.myshopify\.com$/.test(shop) ||
          (subject !== null && !isUuid(subject)) || (order !== null && !/^[1-9][0-9]{0,19}$/.test(order)) ||
          keys.some(key => !["view", "channel", "shop", "subjectRef", "orderRef"].includes(key)) || new Set(keys).size !== keys.length) {
        return errorJson(res, 400, "Choose a DTC shop.");
      }
      const { data, error } = await getSupabase().rpc(order !== null ? "hommio_order_amount_detail" : subject === null ? "hommio_shop_order_report" : "hommio_person_order_report", {
        p_customer: customer.id, p_shop: shop, p_as_of: null, ...(order === null ? {} : {p_order: order}), ...(subject === null ? {} : {p_person: subject}),
      });
      return error ? errorJson(res, 503, "Order report is temporarily unavailable.") : json(res, 200, data);
    }
    if (new Set(keys).size !== keys.length || keys.some(k => !["channel", "subjectRef", "cardSn", "asOf", "view"].includes(k)) ||
        !["list", "commerce", "survey", "bookmarks", "recipes", "ingredients", "quikr"].includes(view) || (["recipes", "bookmarks", "survey"].includes(view) && sn === null) || (["commerce", "ingredients", "quikr"].includes(view) && (sn === null || asOf !== null)) ||
        channel !== "dtc" || (subject === null) === (sn === null) ||
        (subject !== null && !isUuid(subject)) || (sn !== null && (!sn.trim() || sn.length > 160)) || (asOf !== null &&
          (!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?(?:Z|[+-]\d\d:\d\d)$/.test(asOf) ||
           !Number.isFinite(Date.parse(asOf)) || Date.parse(asOf) > Date.now()))) {
      return errorJson(res, 400, "Choose a card, DTC channel and valid observation time.");
    }
    const { data, error } = view === "quikr"
      ? await getSupabase().rpc("hommio_quikr_sessions_by_sn",{k:customer.id,ch:channel,card_sn:sn})
      : view === "ingredients"
      ? await getSupabase().rpc("hommio_demo_recipe_list_report",{k:customer.id,ch:channel,card_sn:sn})
      : view === "recipes"
      ? await getSupabase().rpc("hommio_demo_recipe_report", {k:customer.id,ch:channel,card_sn:sn,as_of:asOf})
      : view === "bookmarks"
      ? await getSupabase().rpc("hommio_community_save_report", {k:customer.id,ch:channel,card_sn:sn,as_of:asOf})
      : view === "survey"
      ? await getSupabase().rpc("hommio_survey_declarations_by_sn", {p_customer:customer.id,p_channel:channel,p_sn:sn,p_as_of:asOf})
      : view === "commerce"
      ? await getSupabase().rpc("hommio_commerce_evidence_by_sn", { p_customer: customer.id, p_channel: channel, p_sn: sn })
      : await getSupabase().rpc(sn === null ? "hommio_list_evidence" : "hommio_list_evidence_by_sn", {
      p_customer: customer.id, p_channel: channel, ...(sn === null ? {p_subject: subject} : {p_sn: sn}), p_as_of: asOf,
    });
    if (error) return errorJson(res, 503, "Card evidence is temporarily unavailable.");
    if (!data) return errorJson(res, 404, "Card evidence unavailable.");
    return json(res, 200, data);
  } catch (err) {
    if (err instanceof AuthError) return errorJson(res, err.statusCode, err.message);
    return errorJson(res, 503, "Card evidence is temporarily unavailable.");
  }
}
