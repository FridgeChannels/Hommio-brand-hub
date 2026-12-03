import { createHmac } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { Readable } from "node:stream";
import { afterEach, expect, it, vi } from "vitest";
import { resolveShopifyAdminToken, saveShopifyOfflineToken } from "../../src/shopify/admin-token.js";
import { handleShopifyOAuthCallback, handleShopifyOAuthStart } from "../../src/api/shopify-oauth.js";

const mocks = vi.hoisted(() => ({ config: vi.fn(), brand: vi.fn(() => 824), save: vi.fn(), storeSecret: vi.fn(), resolveSecret: vi.fn() }));
vi.mock("../../src/repositories/customer-shopify-config.repo.js", () => ({
  getShopifyConfigByCustomerId: mocks.config,
  upsertShopifyConfig: mocks.save,
}));
vi.mock("../../src/api/tenant-context.js", () => ({
  assertRequestCanWriteConfig: async () => {},
  getRequestCustomerId: mocks.brand,
}));
vi.mock("../../src/clients/secrets.client.js", async (importOriginal) => ({
  ...await importOriginal<typeof import("../../src/clients/secrets.client.js")>(),
  hasSecret: async () => true,
  storeSecret: mocks.storeSecret,
  resolveSecret: mocks.resolveSecret,
}));
vi.mock("../../src/config/env.js", () => ({ env: {
  nodeEnv: "development",
  shopifyClientId: "shared-test-app",
  shopifyClientSecret: "unit-test-shared",
  shopifyAppHost: "https://brand.example",
} }));
afterEach(() => { vi.unstubAllEnvs(); vi.clearAllMocks(); });

it.each([
  ["legacy", ["read_orders", "write_discounts"]],
  ["updated", ["read_products", "read_orders", "write_discounts"]],
])("requests product access once and preserves other permissions for a %s brand", async (_label, scopes) => {
  const shop = "qa-store.myshopify.com";
  mocks.config.mockResolvedValue({ shop_domain: shop, scopes });
  const req = Readable.from([Buffer.from(JSON.stringify({ shop }))]) as IncomingMessage;
  const response = { writeHead: vi.fn(), end: vi.fn() };
  await handleShopifyOAuthStart(req, response as unknown as ServerResponse);
  expect(response.writeHead).toHaveBeenCalledWith(200, expect.anything());
  const target = new URL(JSON.parse(response.end.mock.calls[0][0]).authorizeUrl);
  expect(target.hostname).toBe(shop);
  expect(target.searchParams.get("scope")?.split(",").sort())
    .toEqual(["read_orders", "read_products", "write_discounts"]);
});

it.each([
  [824, "dev-store.myshopify.com", "development", 200, "local-test-app"],
  [824, "different-store.myshopify.com", "development", 400, null],
  [827, "dev-store.myshopify.com", "development", 200, "shared-test-app"],
  [824, "dev-store.myshopify.com", "production", 200, "shared-test-app"],
] as const)("routes brand %i for %s in %s through the correct merchant app", async (brand, shop, mode, status, client) => {
  vi.stubEnv("NODE_ENV", mode);
  vi.stubEnv("SHOPIFY_LOCAL_BRAND_ID", "824");
  vi.stubEnv("SHOPIFY_LOCAL_SHOP_DOMAIN", "dev-store.myshopify.com");
  vi.stubEnv("SHOPIFY_LOCAL_CLIENT_ID", "local-test-app");
  vi.stubEnv("SHOPIFY_LOCAL_CLIENT_SECRET", "unit-test-only");
  mocks.brand.mockReturnValueOnce(brand);
  mocks.config.mockResolvedValue({ shop_domain: "dev-store.myshopify.com", scopes: ["read_products"] });
  const req = Readable.from([Buffer.from(JSON.stringify({ shop }))]) as IncomingMessage;
  const response = { writeHead: vi.fn(), end: vi.fn() };
  await handleShopifyOAuthStart(req, response as unknown as ServerResponse);
  expect(response.writeHead).toHaveBeenCalledWith(status, expect.anything());
  expect(mocks.save).not.toHaveBeenCalled();
  if (client) {
    const params = new URL(JSON.parse(response.end.mock.calls[0][0]).authorizeUrl).searchParams;
    expect(params.get("client_id")).toBe(client);
    expect(params.get("redirect_uri")).toBe((client === "local-test-app"
      ? "http://127.0.0.1:4180" : "https://brand.example") + "/api/shopify/oauth/callback");
  }
});

it("requests an expiring offline grant and does not save an unverified shop as connected", async () => {
  const shop = "dev-store.myshopify.com";
  mocks.config.mockResolvedValue({ shop_domain: shop, scopes: ["read_products"] });
  const req = Readable.from([Buffer.from(JSON.stringify({ shop }))]) as IncomingMessage;
  const response = { writeHead: vi.fn(), end: vi.fn() };
  await handleShopifyOAuthStart(req, response as unknown as ServerResponse);
  const state = new URL(JSON.parse(response.end.mock.calls[0][0]).authorizeUrl).searchParams.get("state");
  const callback = new URL("http://127.0.0.1:4180/api/shopify/oauth/callback");
  const signed = `code=test-code&shop=${shop}&state=${state}`;
  callback.search = signed + "&hmac=" + createHmac("sha256", "unit-test-shared").update(signed).digest("hex");
  const requests = vi.fn()
    .mockResolvedValueOnce(Response.json({
      access_token: "test-access", refresh_token: "test-refresh",
      expires_in: 3600, refresh_token_expires_in: 7776000, scope: "read_products",
    }))
    .mockResolvedValueOnce(new Response(null, { status: 403 }));
  vi.stubGlobal("fetch", requests);
  const redirect = { writeHead: vi.fn(), end: vi.fn() };
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    await handleShopifyOAuthCallback(redirect as unknown as ServerResponse, callback);
    const body = requests.mock.calls[0][1].body as string | URLSearchParams;
    expect(new URLSearchParams(body).get("expiring")).toBe("1");
    expect(mocks.storeSecret).not.toHaveBeenCalled();
    expect(mocks.save).not.toHaveBeenCalled();
    expect(redirect.writeHead.mock.calls[0][1].Location).toContain("shopify_oauth=failed");
  } finally {
    log.mockRestore();
    vi.unstubAllGlobals();
  }
});

it("coalesces competing readers into one refresh and stores the new pair together", async () => {
  const shop = "dev-store.myshopify.com";
  const ref = "unit-test-reference";
  const config = { customer_id: 824, shop_domain: shop, access_token_ref: ref };
  let value = "";
  mocks.storeSecret.mockImplementation(async (_ref, next) => { value = next; });
  mocks.resolveSecret.mockImplementation(async () => value);
  await saveShopifyOfflineToken(ref, {
    clientId: "shared-test-app", shop,
    accessToken: "expired-access", refreshToken: "current-refresh",
    expiresAt: Date.now() - 1000, refreshExpiresAt: Date.now() + 300000,
  });
  const request = vi.fn().mockResolvedValue(Response.json({
    access_token: "renewed-access", refresh_token: "renewed-refresh",
    expires_in: 3600, refresh_token_expires_in: 7776000,
  }));
  vi.stubGlobal("fetch", request);
  try {
    await expect(Promise.all([resolveShopifyAdminToken(config), resolveShopifyAdminToken(config)]))
      .resolves.toEqual(["renewed-access", "renewed-access"]);
    expect(request).toHaveBeenCalledTimes(1);
    const body = request.mock.calls[0][1].body as URLSearchParams;
    expect(body.get("grant_type")).toBe("refresh_token");
    expect(body.get("refresh_token")).toBe("current-refresh");
    expect(mocks.storeSecret).toHaveBeenCalledTimes(2);
    expect(value).toContain('"refreshToken":"renewed-refresh"');
    await expect(resolveShopifyAdminToken(config)).resolves.toBe("renewed-access");
    expect(request).toHaveBeenCalledTimes(1);
  } finally {
    vi.unstubAllGlobals();
    mocks.storeSecret.mockReset();
    mocks.resolveSecret.mockReset();
  }
});
