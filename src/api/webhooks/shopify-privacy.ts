import type { IncomingMessage, ServerResponse } from "node:http";
import { getSupabase } from "../../clients/supabase.client.js";
import { verifyShopifyWebhookHmac } from "../../shopify/webhook.verify.js";

const maxBodyBytes = 1_048_576;
const integerId = /^[1-9]\d{0,19}$/;
const shopDomainPattern = /^[a-z0-9][a-z0-9-]{0,62}\.myshopify\.com$/;
const deliveryIdPattern = /^[a-z0-9_-]{1,128}$/i;

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown> : null;
}

function id(value: unknown): string | null {
  const text = typeof value === "string" || (typeof value === "number" && Number.isSafeInteger(value))
    ? String(value) : "";
  return integerId.test(text) ? text : null;
}

function readPayload(rawBody: Buffer) {
  // Shopify may send numeric IDs beyond JavaScript's exact integer range.
  const value: unknown = JSON.parse(rawBody.toString("utf8"), (_key, item: unknown, context?: { source?: string }) =>
    typeof item === "number" && !Number.isSafeInteger(item) && context?.source && integerId.test(context.source)
      ? context.source : item);
  return record(value);
}

function subject(payload: Record<string, unknown>, topic: string) {
  if (topic === "shop/redact") {
    if (["customer", "orders_requested", "orders_to_redact", "data_request"].some(key => key in payload)) return null;
    return { shopify_request_id: null, subject_customer_id: null, subject_email: null, order_ids: [] };
  }
  const isDataRequest = topic === "customers/data_request";
  const customer = record(payload.customer);
  const customerId = id(customer?.id);
  const email = typeof customer?.email === "string" ? customer.email.trim().toLowerCase() : null;
  const emailOnly = !customerId && email && email.length <= 254 && /^[^\s@]+@[^\s@]+$/.test(email) ? email : null;
  const requestId = id(record(payload.data_request)?.id);
  const orderValues = payload[isDataRequest ? "orders_requested" : "orders_to_redact"];
  if ((!customerId && !emailOnly) || (isDataRequest ? !requestId : "data_request" in payload)
    || !Array.isArray(orderValues)) return null;
  const orderIds = orderValues.map(id);
  if (orderIds.some(value => value === null)) return null;
  return { shopify_request_id: requestId, subject_customer_id: customerId, subject_email: emailOnly,
    order_ids: [...new Set(orderIds)] };
}

function reply(res: ServerResponse, status: number, body: string): void {
  res.writeHead(status, { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" });
  res.end(body);
}

export async function handleShopifyPrivacyWebhook(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const appClientId = process.env.SHOPIFY_PRIVACY_CLIENT_ID?.trim();
  const appSecret = process.env.SHOPIFY_PRIVACY_CLIENT_SECRET;
  if (!appClientId || !appSecret) {
    reply(res, 503, "Shopify privacy endpoint unavailable.");
    return;
  }

  const hmac = req.headers["x-shopify-hmac-sha256"];
  if (typeof hmac !== "string" || !/^[A-Za-z0-9+/]{43}=$/.test(hmac)) {
    reply(res, 401, "Invalid Shopify signature.");
    return;
  }

  const chunks: Buffer[] = [];
  let size = 0;
  try {
    for await (const chunk of req.iterator({ destroyOnReturn: false })) {
      const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      size += bytes.length;
      if (size > maxBodyBytes) {
        req.resume();
        reply(res, 413, "Shopify privacy request is too large.");
        return;
      }
      chunks.push(bytes);
    }
  } catch {
    reply(res, 400, "Invalid Shopify request body.");
    return;
  }
  const rawBody = Buffer.concat(chunks, size);
  if (!verifyShopifyWebhookHmac(rawBody, hmac, appSecret)) {
    reply(res, 401, "Invalid Shopify signature.");
    return;
  }

  const topic = req.headers["x-shopify-topic"];
  const eventId = req.headers["x-shopify-event-id"] || req.headers["x-shopify-webhook-id"];
  if ((topic !== "customers/data_request" && topic !== "customers/redact" && topic !== "shop/redact")
      || typeof eventId !== "string" || !deliveryIdPattern.test(eventId)) {
    reply(res, 400, "Invalid Shopify privacy topic or delivery ID.");
    return;
  }
  if (req.headers["content-type"]?.split(";")[0]?.trim().toLowerCase() !== "application/json") {
    reply(res, 415, "Shopify privacy requests require JSON.");
    return;
  }

  let payload: Record<string, unknown> | null;
  try {
    payload = readPayload(rawBody);
  } catch {
    payload = null;
  }
  const shopId = id(payload?.shop_id);
  const shopDomain = typeof payload?.shop_domain === "string" ? payload.shop_domain.toLowerCase() : "";
  const headerDomain = req.headers["x-shopify-shop-domain"];
  const requestedSubject = payload && subject(payload, topic);
  if (!shopId || !shopDomainPattern.test(shopDomain) || typeof headerDomain !== "string"
    || shopDomain !== headerDomain.toLowerCase() || !requestedSubject) {
    reply(res, 400, "Invalid Shopify privacy payload.");
    return;
  }

  try {
    const { error } = await getSupabase().from("hommio_shopify_privacy_request").upsert({
      app_client_id: appClientId, shop_id: shopId, shop_domain: shopDomain, topic, event_id: eventId,
      ...requestedSubject,
    }, { onConflict: "app_client_id,shop_id,topic,event_id", ignoreDuplicates: true })
      .abortSignal(AbortSignal.timeout(3500));
    if (error) throw error;
    reply(res, 200, "OK");
  } catch {
    console.error("[shopify-privacy] Could not persist authenticated delivery.");
    reply(res, 503, "Shopify privacy endpoint could not accept the request.");
  }
}
