import { readBrandDisplayName } from "../repositories/brand-identity.repo.js";
import { createHash } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { getSupabase } from "../clients/supabase.client.js";
import { communityAgreementText as text, communityAgreementVersion as version } from "../hommio/community-agreement.js";
import { getCurrentCustomer } from "../lib/auth/getCurrentCustomer.js";
import { errorJson, json, readJsonBody } from "./http.js";

const sha256 = createHash("sha256").update(text).digest("hex");

function sameOrigin(req: IncomingMessage) {
  const { origin, host, "sec-fetch-site": site } = req.headers;
  if (!host || !origin || (site && site !== "same-origin")) return false;
  return origin === "https://" + host ||
    (/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host) && origin === "http://" + host);
}

export async function communityAgreement(req: IncomingMessage, res: ServerResponse, url: URL) {
  res.setHeader("Cache-Control", "private, no-store");
  if (req.method !== "GET" && req.method !== "POST") return errorJson(res,405,"Method not allowed.");
  const channel = url.searchParams.get("channel");
  if (channel !== "dtc" && channel !== "amazon") return errorJson(res,400,"Select a sales channel.");
  if (req.method === "POST" && (!sameOrigin(req) || !/^application\/json(?:;|$)/i.test(req.headers["content-type"] || ""))) {
    return errorJson(res,403,"Open Community in Brand Hub.");
  }
  try {
    const current = await getCurrentCustomer(req,res);
    if (!current) return errorJson(res,401,"Sign in to continue.");
    const { customer, authUser } = current;
    if (Number(customer.status) !== 1 || customer.auth_user_id !== authUser.id) {
      return errorJson(res,403,"Only a brand administrator can authorize Community.");
    }
    const brand = Number(customer.id);
    const actor = authUser.id;
    const db = getSupabase();
    if (req.method === "GET") {
      const [{data:receipt,error}, brandName] = await Promise.all([
        db.from("hommio_community_agreement").select("*").eq("customer_id",brand).maybeSingle(),
        readBrandDisplayName(brand),
      ]);
      if (error) return errorJson(res,503,"Could not load the authorization. Try again.");
      return json(res,200,{brand,actor,brandName,
        version,text,sha256,available:true,receipt});
    }
    const body = await readJsonBody<Record<string,unknown>>(req,4096).catch(() => null);
    if (body?.action === "turn-off" || body?.action === "turn-on") {
      const enabled = body.action === "turn-on";
      if (body.confirmed !== true) return errorJson(res,400,"Confirm this change first.");
      if (body.brand !== brand || body.actor !== actor) {
        return errorJson(res,409,"Reload Community and check your access.");
      }
      // Resume using the immutable receipt the brand originally accepted.
      let signedDigest = sha256;
      if (enabled) {
        const {data:receipt,error} = await db.from("hommio_community_agreement")
          .select("sha256").eq("customer_id",brand).maybeSingle();
        if (error) return errorJson(res,503,"Could not verify Community status. Try again.");
        if (!receipt?.sha256) return errorJson(res,409,"Community status changed. Reload the page.");
        signedDigest = receipt.sha256;
      }
      const {data,error} = await db.rpc("hommio_switch_community",{
        p_customer:brand,p_actor:actor,p_enabled:enabled,p_sha256:signedDigest,
      });
      if (error?.code === "P0001") return errorJson(res,409,"Community status changed. Reload the page.");
      if (error || data?.enabled !== enabled) return errorJson(res,503,"Could not update Community. Try again.");
      return json(res,200,{enabled});
    }
    if (body?.accepted !== true) return errorJson(res,400,"Confirm the authorization first.");
    if (typeof body.brandName !== "string" || !body.brandName.trim() || body.version !== version || body.sha256 !== sha256 ||
        body.brand !== brand || body.actor !== actor) {
      return errorJson(res,409,"Reload Community and review the current authorization.");
    }
    const {data:receipt,error} = await db.rpc("hommio_accept_community_agreement",{
      p_customer:brand,p_actor:actor,p_channel:channel,p_version:version,p_text:text,
      p_sha256:sha256,p_accepted:true,p_brand_name:body.brandName
    });
    if (error?.code === "P0001") return errorJson(res,409,"Brand details or access changed. Reload Community and review the authorization.");
    if (error || !receipt?.id) return errorJson(res,503,"Could not confirm activation. Try again.");
    return json(res,200,{receipt});
  } catch {
    return errorJson(res,503,"Could not verify Community status. Try again.");
  }
}
