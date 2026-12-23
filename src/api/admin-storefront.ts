import type { IncomingMessage, ServerResponse } from "node:http";
import { getSupabase } from "../clients/supabase.client.js";
import { ShopifyAdminAuthorizationError, shopifyGraphql } from "../clients/shopify.client.js";
import { getCurrentCustomer } from "../lib/auth/getCurrentCustomer.js";
import { AuthError } from "../lib/auth/errors.js";
import {
  getRequestCustomerId,
  assertRequestCanWriteConfig,
  workspaceAccount,
} from "./tenant-context.js";
import { json, errorJson, readJsonBody } from "./http.js";
import { publicUrl, readStoreOrigins } from "./card-outbound.js";
import { getShopifyConfigByCustomerId } from "../repositories/customer-shopify-config.repo.js";
import { resolveShopifyAdminToken } from "../shopify/admin-token.js";
import type { CustomerShopifyConfig } from "../coupons/coupon.types.js";

const shopDomainPattern = /^[a-z0-9][a-z0-9-]{0,62}\.myshopify\.com$/;

export async function verifyPublicStorefront(domain: string, signal = AbortSignal.timeout(8000), includePages = false) {
  if (!shopDomainPattern.test(domain)) return null;
  const reply = await fetch("https://" + domain + "/api/2026-10/graphql.json", {
    method: "POST",
    redirect: "error",
    signal,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ query: includePages
      ? "{ shop { primaryDomain { url } } pages(first:100) { nodes { handle title } } }"
      : "{ shop { primaryDomain { url } } }" }),
  });
  if (!reply.ok) return null;
  const data = (await reply.json()) as {
    data?: { shop?: { primaryDomain?: { url?: string } }; pages?: {nodes?: {handle:string; title:string}[]} };
  };
  const address = publicUrl(data.data?.shop?.primaryDomain?.url);
  if (!address) return null;
  const pages = data.data?.pages?.nodes;
  return { domain, origin: new URL(address).origin, ...(includePages && Array.isArray(pages) ? {pages} : {}) };
}

export async function verifyConnectedStorefront(config: CustomerShopifyConfig) {
  const domain = config.shop_domain;
  if (!shopDomainPattern.test(domain) || !/^20\d{2}-(01|04|07|10)$/.test(config.api_version)) return null;
  const token = await resolveShopifyAdminToken(config);
  const data = await shopifyGraphql<{ shop: { primaryDomain: { url: string } } }>(
    domain, token, "{ shop { primaryDomain { url } } }", undefined, config.api_version,
    { redirect: "error", signal: AbortSignal.timeout(8000) },
  );
  const address = publicUrl(data.shop?.primaryDomain?.url);
  return address ? { domain, origin: new URL(address).origin } : null;
}

async function verifiedDomains(brand: number, writable: boolean) {
  const { origins, connectedShop, primary, pending } = await readStoreOrigins(brand);
  return {
    primary, pending,
    domains: origins.map(origin => new URL(origin).hostname),
    connected: Boolean(connectedShop),
    canVerify: writable && Boolean(connectedShop),
  };
}

export async function adminStorefront(
  req: IncomingMessage,
  res: ServerResponse,
) {
  res.setHeader("Cache-Control", "private, no-store");
  try {
    if (req.method !== "GET" && req.method !== "POST")
      return errorJson(res, 405, "Method not allowed.");
    if (req.method === "GET" && new URL(req.url ?? "/", "http://localhost").searchParams.get("view") === "verified-domains") {
      const current = await getCurrentCustomer(req, res);
      if (!current) return errorJson(res, 401, "Sign in to view your verified store domains.");
      return json(res, 200, await verifiedDomains(Number(current.customer.id), workspaceAccount(current).access.role === "Admin"));
    }
    if (req.method === "POST") await assertRequestCanWriteConfig(req, res, "admin");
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
    const body = await readJsonBody<{ action?: string; domain?: unknown }>(req);
    const reverify = body?.action === "reverify";
    const config = await getShopifyConfigByCustomerId(brand, { activeOnly: true });
    if (!reverify && config) return errorJson(res, 409, "Refresh domains using your connected Shopify store.");
    if (reverify && !config) return errorJson(res, 409, "Connect your Shopify store to verify its primary domain.");
    const domain = config?.shop_domain ?? (typeof body?.domain === "string" ? body.domain.trim().toLowerCase() : null);
    if (domain === null)
      return errorJson(res, 400, "Enter the shop's myshopify.com domain.");
    const store = config ? await verifyConnectedStorefront(config) : domain ? await verifyPublicStorefront(domain) : null;
    if (domain && !store)
      return errorJson(
        res,
        400,
        "Could not verify this public Shopify storefront.",
      );
    if (reverify && (await readStoreOrigins(brand)).connectedShop !== domain)
      return errorJson(res, 409, "The connected store changed. Refresh and try again.");
    const { error } = await table.upsert(
      {
        customer_id: brand,
        channel: "dtc",
        storefront_shop_domain: store?.domain ?? null,
        storefront_origin: store?.origin ?? null,
        storefront_grant_at: config?.installed_at,
      },
      { onConflict: "customer_id,channel" },
    );
    if (error?.code === "P0001") return errorJson(res, 409, "The connected store changed. Refresh and try again.");
    if (error) throw error;
    if (reverify) return json(res, 200, await verifiedDomains(brand, true));
    return json(res, 200, {
      domain: store?.domain ?? "",
      origin: store?.origin ?? "",
    });
  } catch (e) {
    return errorJson(
      res,
      e instanceof AuthError ? e.statusCode : e instanceof ShopifyAdminAuthorizationError ? 409 : 503,
      e instanceof ShopifyAdminAuthorizationError ? "Reconnect Shopify to verify the primary store domain."
        : "Could not access the public storefront configuration. Try again.",
    );
  }
}
