import { createHash, timingSafeEqual } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { getSupabase } from "../clients/supabase.client.js";
import { discoveryPosts, discoveryPrompt, discoveryUuid } from "../hommio/community-discovery.js";
import { errorJson, json, readJsonBody, toErrorMessage } from "./http.js";

function hasWorkerToken(authorization: string, secret: string) {
  const digest = (value: string) => createHash("sha256").update(value).digest();
  return timingSafeEqual(digest(authorization), digest("Bearer " + secret));
}

export async function handleInternalCommunityDiscovery(req: IncomingMessage, res: ServerResponse) {
  res.setHeader("Cache-Control", "private, no-store");
  if (req.method !== "POST") return errorJson(res, 405, "Method not allowed.");
  const secret = process.env.HOMMIO_COMMUNITY_WORKER_TOKEN?.trim();
  if (!secret) return errorJson(res, 503, "Community worker access is unavailable.");
  if (!hasWorkerToken(req.headers.authorization ?? "", secret)) return errorJson(res, 401, "Unauthorized.");

  try {
    const body = await readJsonBody<Record<string, unknown>>(req, 512_000);
    if (!body || typeof body !== "object" || Array.isArray(body)) return errorJson(res, 400, "Expected a worker request.");
    const db = getSupabase();
    if (body.action === "claim") {
      const { data, error } = await db.rpc("hommio_claim_community_discovery");
      if (error) return errorJson(res, 503, "Could not claim Community work.");
      return json(res, 200, { job: data ? { ...data, prompt: discoveryPrompt(data.promptVersion) } : null });
    }
    if ((body.action !== "complete" && body.action !== "fail") ||
        typeof body.id !== "string" || !discoveryUuid.test(body.id) ||
        typeof body.lease !== "string" || !discoveryUuid.test(body.lease)) {
      return errorJson(res, 400, "Choose a worker action and provide the claim ID and lease.");
    }
    const failed = body.action === "fail";
    const posts = failed ? [] : discoveryPosts(body.posts);
    const { data, error } = await db.rpc("hommio_finish_community_discovery", {
      p_run: body.id, p_lease: body.lease, p_posts: posts, p_failed: failed,
    });
    if (error || !data) return errorJson(res, 503, "Could not record Community results.");
    if (data.error === "lease") return errorJson(res, 409, "The claim is no longer active.");
    json(res, 200, data);
  } catch (error) {
    errorJson(res, 400, toErrorMessage(error, "Invalid Community results."));
  }
}
