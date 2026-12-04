import { createHmac } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { Readable } from "node:stream";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { handleRequest } from "../../src/index.js";

const mocks = vi.hoisted(() => ({ from: vi.fn(), upsert: vi.fn() }));
vi.mock("../../src/clients/supabase.client.js", () => ({
  getSupabase: () => ({ from: mocks.from }),
}));

const appClientId = "hommio-review-app";
const appSecret = "test-signing-key";
const store = { shop_id: 120, shop_domain: "shop-a.myshopify.com" };

function request(
  topic: string,
  payload: Record<string, unknown> | string,
  options: { key?: string; headers?: Record<string, string>; method?: string } = {},
) {
  const body = typeof payload === "string" ? payload : JSON.stringify(payload);
  const req = Readable.from([Buffer.from(body)]) as IncomingMessage;
  req.method = options.method ?? "POST";
  req.url = "/webhooks/shopify/privacy";
  req.headers = {
    host: "brandhub.example",
    "content-type": "application/json; charset=utf-8",
    "x-shopify-topic": topic,
    "x-shopify-shop-domain": store.shop_domain,
    "x-shopify-event-id": "event-1",
    "x-shopify-webhook-id": "delivery-1",
    "x-shopify-hmac-sha256": createHmac("sha256", options.key ?? appSecret).update(body).digest("base64"),
    ...options.headers,
  };
  const response = { writeHead: vi.fn(), end: vi.fn() };
  const complete = handleRequest(req, response as unknown as ServerResponse);
  return { complete, ...response };
}

beforeEach(() => {
  vi.stubEnv("SHOPIFY_PRIVACY_CLIENT_ID", appClientId);
  vi.stubEnv("SHOPIFY_PRIVACY_CLIENT_SECRET", appSecret);
  mocks.from.mockReturnValue({
    upsert: (...args: unknown[]) => ({ abortSignal: () => mocks.upsert(...args) }),
  });
  mocks.upsert.mockResolvedValue({ error: null });
});

afterEach(() => {
  vi.resetAllMocks();
  vi.unstubAllEnvs();
});

describe("Shopify privacy webhook", () => {
  it("rejects unsigned and differently signed requests without opening the database", async () => {
    for (const options of [{ headers: { "x-shopify-hmac-sha256": "" } }, { key: "old-app-signing-key" }]) {
      const response = request("shop/redact", store, options);
      await response.complete;
      expect(response.writeHead).toHaveBeenCalledWith(401, expect.anything());
    }
    expect(mocks.from).not.toHaveBeenCalled();
  });

  it("keeps only the request and stable subject identifiers for a customer data request", async () => {
    const response = request("customers/data_request", {
      ...store, orders_requested: [2100, 2100, "2101"], data_request: { id: 90 },
      customer: { id: 240, email: "discard@example.test", phone: "+15555550101" },
    });
    await response.complete;
    expect(response.writeHead).toHaveBeenCalledWith(200, expect.anything());
    expect(mocks.from).toHaveBeenCalledWith("hommio_shopify_privacy_request");
    expect(mocks.upsert).toHaveBeenCalledWith({
      app_client_id: appClientId, shop_id: "120", shop_domain: store.shop_domain,
      topic: "customers/data_request", event_id: "event-1", shopify_request_id: "90",
      subject_customer_id: "240", subject_email: null, order_ids: ["2100", "2101"],
    }, { onConflict: "app_client_id,shop_id,topic,event_id", ignoreDuplicates: true });
  });

  it("accepts the documented email-only redaction and delivery-ID fallback", async () => {
    const response = request("customers/redact", {
      ...store, customer: { email: " Test@Example.test ", phone: "unused" }, orders_to_redact: [52],
    }, { headers: { "x-shopify-event-id": "" } });
    await response.complete;
    expect(response.writeHead).toHaveBeenCalledWith(200, expect.anything());
    expect(mocks.upsert).toHaveBeenCalledWith(expect.objectContaining({
      topic: "customers/redact", event_id: "delivery-1", subject_customer_id: null,
      subject_email: "test@example.test", order_ids: ["52"],
    }), expect.anything());
  });

  it("preserves a numeric Shopify identifier larger than the JavaScript safe integer range", async () => {
    const response = request("shop/redact", '{"shop_id":9007199254740993,"shop_domain":"shop-a.myshopify.com"}');
    await response.complete;
    expect(response.writeHead).toHaveBeenCalledWith(200, expect.anything());
    expect(mocks.upsert).toHaveBeenCalledWith(expect.objectContaining({ shop_id: "9007199254740993" }), expect.anything());
  });

  it("acknowledges shop redaction after storage, with no mutations to merchant data", async () => {
    let persist!: (result: { error: null }) => void;
    mocks.upsert.mockReturnValueOnce(new Promise(resolve => { persist = resolve; }));
    const response = request("shop/redact", store);
    await vi.waitFor(() => expect(mocks.upsert).toHaveBeenCalledOnce());
    expect(response.writeHead).not.toHaveBeenCalled();
    persist({ error: null });
    await response.complete;
    expect(response.writeHead).toHaveBeenCalledWith(200, expect.anything());
    expect(mocks.from.mock.calls).toEqual([["hommio_shopify_privacy_request"]]);
    expect(mocks.upsert).toHaveBeenCalledWith(expect.objectContaining({
      topic: "shop/redact", subject_customer_id: null, subject_email: null, order_ids: [],
    }), expect.anything());
  });

  it("does not accept a different shop header or reinterpret a customer request as a shop purge", async () => {
    const wrongShop = request("shop/redact", store, { headers: { "x-shopify-shop-domain": "shop-b.myshopify.com" } });
    const wrongTopic = request("shop/redact", { ...store, customer: { id: 240 }, orders_to_redact: [52] });
    const unsupported = request("orders/create", store);
    for (const response of [wrongShop, wrongTopic, unsupported]) {
      await response.complete;
      expect(response.writeHead).toHaveBeenCalledWith(400, expect.anything());
    }
    expect(mocks.from).not.toHaveBeenCalled();
  });

  it("returns a retryable error when persistence fails and stays unavailable without a configured app", async () => {
    mocks.upsert.mockResolvedValueOnce({ error: { message: "database unavailable" } });
    const failure = request("shop/redact", store);
    await failure.complete;
    expect(failure.writeHead).toHaveBeenCalledWith(503, expect.anything());
    expect(failure.end).not.toHaveBeenCalledWith(expect.stringContaining("database unavailable"));

    vi.stubEnv("SHOPIFY_PRIVACY_CLIENT_ID", "");
    const disabled = request("shop/redact", store);
    await disabled.complete;
    expect(disabled.writeHead).toHaveBeenCalledWith(503, expect.anything());
    expect(mocks.upsert).toHaveBeenCalledOnce();
  });
});
