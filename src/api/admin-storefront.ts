import type { IncomingMessage, ServerResponse } from "node:http";
import { getSupabase } from "../clients/supabase.client.js";
import { AuthError } from "../lib/auth/errors.js";
import {
  getRequestCustomerId,
  assertRequestCanWriteConfig,
} from "./tenant-context.js";
import { json, errorJson, readJsonBody } from "./http.js";

const shopDomainPattern = /^[a-z0-9][a-z0-9-]{0,62}\.myshopify\.com$/;

export async function verifyPublicStorefront(domain: string) {
  if (!shopDomainPattern.test(domain)) return null;
  const reply = await fetch("https://" + domain + "/api/2026-10/graphql.json", {
    method: "POST",
    redirect: "error",
    signal: AbortSignal.timeout(8000),
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ query: "{ shop { primaryDomain { url } } }" }),
  });
  if (!reply.ok) return null;
  const data = (await reply.json()) as {
    data?: { shop?: { primaryDomain?: { url?: string } } };
  };
  const raw = data.data?.shop?.primaryDomain?.url;
  if (!raw) return null;
  const url = new URL(raw);
  return url.protocol === "https:" &&
    !url.username &&
    !url.password &&
    !url.port
    ? { domain, origin: url.origin }
    : null;
}

export async function adminStorefront(
  req: IncomingMessage,
  res: ServerResponse,
) {
  try {
    if (req.method !== "GET" && req.method !== "POST")
      return errorJson(res, 405, "Method not allowed.");
    if (req.method === "POST") await assertRequestCanWriteConfig(req, res);
    const brand = await getRequestCustomerId(req, res);
    const table = getSupabase().from("hommio_channel_content");
    if (req.method === "GET") {
      const { data, error } = await table
        .select("storefront_shop_domain,storefront_origin")
        .eq("customer_id", brand)
        .eq("channel", "dtc")
        .maybeSingle();
      if (error) throw error;
      return json(res, 200, {
        domain: data?.storefront_shop_domain ?? "",
        origin: data?.storefront_origin ?? "",
      });
    }
    const body = await readJsonBody<{ domain?: unknown }>(req);
    if (typeof body?.domain !== "string")
      return errorJson(res, 400, "Enter the shop's myshopify.com domain.");
    const domain = body.domain.trim().toLowerCase();
    const store = domain ? await verifyPublicStorefront(domain) : null;
    if (domain && !store)
      return errorJson(
        res,
        400,
        "Could not verify this public Shopify storefront.",
      );
    const { error } = await table.upsert(
      {
        customer_id: brand,
        channel: "dtc",
        storefront_shop_domain: store?.domain ?? null,
        storefront_origin: store?.origin ?? null,
      },
      { onConflict: "customer_id,channel" },
    );
    if (error) throw error;
    return json(res, 200, {
      domain: store?.domain ?? "",
      origin: store?.origin ?? "",
    });
  } catch (e) {
    return errorJson(
      res,
      e instanceof AuthError ? e.statusCode : 503,
      "Could not access the public storefront configuration.",
    );
  }
}
