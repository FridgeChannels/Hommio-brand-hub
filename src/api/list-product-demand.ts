import type { IncomingMessage, ServerResponse } from "node:http";
import { getSupabase } from "../clients/supabase.client.js";
import { isUuid } from "../repositories/hommio-brand.repo.js";
import { errorJson, json, readJsonBody } from "./http.js";

export async function listProductDemand(req: IncomingMessage, res: ServerResponse, url: URL, customer: number, actor: string) {
  const params = url.searchParams;
  const shop = params.get("shop"), product = params.get("product");
  const profile = req.method === "GET" && params.get("view")==="product";
  const history = req.method === "GET" && params.has("asOf") && params.has("cardSn");
  if (params.size !== (history ? 4 : profile ? 3 : 2) || !shop || !/^[a-z0-9][a-z0-9-]{0,62}\.myshopify\.com$/.test(shop) || !product || !isUuid(product)) {
    return errorJson(res, 400, "Choose a Shopify store and product.");
  }
  const target = {p_customer: customer, p_shop: shop, p_product: product};
  if (req.method === "GET") {
    let rpc = profile ? "hommio_product_profile" : "hommio_list_product_demand";
    const input: Record<string, unknown> = {...target};
    if (history) {
      const sn = params.get("cardSn") ?? "", cutoff = params.get("asOf") ?? "";
      if (!/^[A-Za-z0-9_-]{1,128}$/.test(sn) ||
          !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?(Z|[+-]\d{2}:\d{2})$/.test(cutoff) ||
          !Number.isFinite(Date.parse(cutoff)) || Date.parse(cutoff) > Date.now()) {
        return errorJson(res,400,"Choose a card and a past timestamp with its time zone.");
      }
      rpc = "hommio_list_demand_at";
      input.p_sn = sn;
      input.p_cut = cutoff;
    }
    const {data,error} = await getSupabase().rpc(rpc,input);
    if (error) return errorJson(res,503,"List demand unavailable.");
    return data ? json(res,200,data) : errorJson(res,404,"Product unavailable.");
  }
  if (!["http://127.0.0.1:4180","http://localhost:4180"].includes(req.headers.origin ?? "") ||
      req.headers.origin !== "http://" + req.headers.host) return errorJson(res,403,"Invalid review origin.");
  if (req.headers["content-type"]?.split(";")[0] !== "application/json") return errorJson(res,415,"Use JSON.");
  let review;
  try {
    review = await readJsonBody<Record<string,unknown>>(req,4096);
  } catch { return errorJson(res,400,"Invalid review."); }
  if (!review || typeof review.label !== "string" || review.label.length > 200 ||
      !["product_name","ingredient_need"].includes(String(review.relation)) || !["approved","rejected"].includes(String(review.state)) ||
      !Number.isSafeInteger(review.expected) || !Number.isSafeInteger(review.catalogRevision)) {
    return errorJson(res,400,"Invalid review.");
  }
  const {data,error} = await getSupabase().rpc("hommio_review_list_label",{...target,p_actor:actor,p_label:review.label,
    p_relation:review.relation,p_state:review.state,p_expected:review.expected,p_catalog_revision:review.catalogRevision});
  if (error) return errorJson(res,503,"Could not save review.");
  if (!data) return errorJson(res,404,"Product or review definition unavailable.");
  if (data.state==="conflict") return errorJson(res,409,"The review or catalog version has changed.");
  return data.state==="invalid" ? errorJson(res,400,"Invalid review.") : json(res,200,data);
}
