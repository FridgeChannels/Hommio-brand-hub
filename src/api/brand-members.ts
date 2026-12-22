import type { IncomingMessage, ServerResponse } from "node:http";
import { allowMailRequest, invitation, inviteMember, mailOrigin, validMailbox } from "../lib/auth/brand-email.js";
import { brandTeam, membershipId, selectTeam } from "../lib/auth/brand-team.js";
import { getCurrentCustomer } from "../lib/auth/getCurrentCustomer.js";
import { WORKSPACE_MEMBER_STATUS } from "../lib/auth/types.js";
import { errorJson, json, readJsonBody } from "./http.js";

export async function handleBrandMembers(req: IncomingMessage, res: ServerResponse) {
  res.setHeader("Cache-Control", "private, no-store");
  if (req.method !== "GET" && req.method !== "POST") return errorJson(res, 405, "Method not allowed.");
  const { origin, host, "sec-fetch-site": site } = req.headers;
  if (req.method === "POST") {
    const local = /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host ?? "");
    if (!host || (origin !== "https://" + host && !(local && origin === "http://" + host)) ||
        (site && site !== "same-origin") || !/^application\/json(?:;|$)/i.test(req.headers["content-type"] ?? "")) {
      return errorJson(res, 403, "Manage access from Brand Hub.");
    }
  }
  try {
    const current = await getCurrentCustomer(req, res);
    if (!current) return errorJson(res, 401, "Sign in to continue.");
    const {customer, authUser} = current;
    const input = req.method === "GET" ? {action:"list"} :
      await readJsonBody<Record<string,unknown>>(req, 2048).catch(() => null);
    if (!input || typeof input !== "object" || "role" in input) return errorJson(res, 400, "Invalid member request.");
    const action = input.action;
    if (action === "home" && !current.sharedOnly && customer.status === WORKSPACE_MEMBER_STATUS) {
      selectTeam(res, "");
      return json(res, 200, {ok:true});
    }
    const switching = current.sharedOnly && (action === "list" || action === "open");
    if ((!switching && customer.status !== 1) || customer.auth_user_id !== authUser.id) {
      return errorJson(res, 403, "Only the workspace Admin can manage members.");
    }
    if (action === "invite" || action === "resend" || action === "cancel") {
      const email = action === "invite" && typeof input.email === "string" ? input.email.trim().toLowerCase() : null;
      const id = action === "invite" ? null : String(input.id ?? "");
      if ((action === "invite" && (!email || !validMailbox(email))) || (id !== null && !membershipId.test(id)))
        return errorJson(res,400,"Enter a valid email or choose an invitation.");
      if (action === "cancel") {
        if (!await invitation("cancel",authUser.id,null,null,id)) return errorJson(res,409,"This invitation is no longer pending.");
      } else {
        if (!mailOrigin()) return errorJson(res,503,"Invitation email is not configured yet.");
        if (!allowMailRequest("invite:"+authUser.id,10) || !allowMailRequest("target:"+authUser.id+":"+(id??email),1))
          return errorJson(res,429,"Please wait a minute before sending another invitation.");
        try {
          if (!await inviteMember(authUser.id,action,email,id))
            return errorJson(res,409,"Check for an existing member, pending invitation or restricted account.");
        } catch {
          return errorJson(res,503,"Could not send this invitation. Refresh the list and try again.");
        }
      }
      return json(res,200,await brandTeam(authUser.id,"list"));
    }
    if (action !== "list" && action !== "add" && action !== "remove" && action !== "open") {
      return errorJson(res, 400, "Unknown member action.");
    }
    const email = action === "add" && typeof input.email === "string" ? input.email.trim().toLowerCase() : null;
    if (action === "add" && (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) {
      return errorJson(res, 400, "Enter a valid Brand Hub email.");
    }
    const id = action === "open" || action === "remove" ? String(input.id ?? "") : null;
    if (id !== null && !membershipId.test(id)) return errorJson(res, 400, "Choose a valid membership.");
    const result = await brandTeam(authUser.id, action, id, email);
    if (!result) return errorJson(res, 409, action === "add"
      ? "Use another active, verified Brand Hub account." : "Access changed. Refresh the page and try again.");
    if (action === "open" && id) {
      selectTeam(res, id);
      return json(res, 200, {ok:true});
    }
    return json(res, 200, result);
  } catch {
    return errorJson(res, 503, "Workspace access is unavailable. Try again.");
  }
}
