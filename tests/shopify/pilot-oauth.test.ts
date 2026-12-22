import { createHmac } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { Readable } from "node:stream";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { handleIntegrationStatus } from "../../src/api/admin-integration-status.js";
import { handleShopifyOAuthCallback, handleShopifyOAuthStart } from "../../src/api/shopify-oauth.js";
import { getShopifyOAuthApp } from "../../src/lib/shopify-oauth-app.js";

const qaBrand = 826;
const pilotShop = "hommio-brand-hub-dev.myshopify.com";
const singleStoreShop = "bmyvk3-td.myshopify.com";
const callback = "https://brandhub.hommio.ai/api/shopify/oauth/callback";
const mocks = vi.hoisted(() => ({
  env: { nodeEnv: "production", shopifyClientId: "", shopifyClientSecret: "", shopifyAppHost: "https://brandhub.hommio.ai" },
  checkAccess: vi.fn(),
  brand: vi.fn(),
  config: vi.fn(),
  save: vi.fn(),
  storeSecret: vi.fn(),
}));

vi.mock("../../src/config/env.js", () => ({ env: mocks.env }));
vi.mock("../../src/api/tenant-context.js", () => ({
  assertRequestCanWriteConfig: mocks.checkAccess,
  getRequestCustomerId: mocks.brand,
}));
vi.mock("../../src/repositories/customer-shopify-config.repo.js", () => ({
  getShopifyConfigByCustomerId: mocks.config,
  upsertShopifyConfig: mocks.save,
}));
vi.mock("../../src/clients/secrets.client.js", async importOriginal => ({
  ...await importOriginal<typeof import("../../src/clients/secrets.client.js")>(),
  hasSecret: async () => true,
  storeSecret: mocks.storeSecret,
}));

beforeEach(() => {
  mocks.env.shopifyAppHost = "https://brandhub.hommio.ai";
  mocks.env.shopifyClientId = "";
  mocks.env.shopifyClientSecret = "";
  mocks.brand.mockResolvedValue(qaBrand);
  mocks.config.mockResolvedValue(null);
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("SHOPIFY_PILOT_BRAND_ID", String(qaBrand));
  vi.stubEnv("SHOPIFY_PILOT_SHOP_DOMAIN", pilotShop);
  vi.stubEnv("SHOPIFY_PILOT_CLIENT_ID", "pilot-app");
  vi.stubEnv("SHOPIFY_PILOT_CLIENT_SECRET", "pilot-secret");
  vi.stubEnv("SHOPIFY_APP_INSTALL_URL", "");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

function response() {
  return { getHeader: vi.fn(), setHeader: vi.fn(), writeHead: vi.fn(), end: vi.fn() };
}

async function start(body: Record<string, string> = {}) {
  const res = response();
  const request = Readable.from([Buffer.from(JSON.stringify(body))]) as IncomingMessage;
  await handleShopifyOAuthStart(request, res as unknown as ServerResponse);
  return { status: res.writeHead.mock.calls[0][0], body: JSON.parse(res.end.mock.calls[0][0]) };
}

function enableSingleStoreApp() {
  vi.stubEnv("SHOPIFY_SINGLE_STORE_BRAND_ID", String(qaBrand));
  vi.stubEnv("SHOPIFY_SINGLE_STORE_DOMAIN", singleStoreShop);
  vi.stubEnv("SHOPIFY_SINGLE_STORE_CLIENT_ID", "qa-my-store-app");
  vi.stubEnv("SHOPIFY_SINGLE_STORE_CLIENT_SECRET", "qa-my-store-secret");
}

it("makes Connect available and goes directly to Shopify with a two-scope grant", async () => {
  const res = response();
  await handleIntegrationStatus({ method: "GET" } as IncomingMessage, res as unknown as ServerResponse,
    new URL("https://brandhub.hommio.ai/api/admin/integration-status?channel=dtc&provider=shopify"));
  expect(JSON.parse(res.end.mock.calls[0][0]).providers.shopify).toMatchObject({ status: "disconnected", canConnect: true });

  // Ignore saved broader scopes on the designated test brand.
  mocks.config.mockResolvedValueOnce({ shop_domain: pilotShop, scopes: ["write_discounts", "read_orders", "read_customers"] });
  const result = await start();
  expect(result.status).toBe(200);
  const target = new URL(result.body.authorizeUrl);
  expect(target.origin).toBe(`https://${pilotShop}`);
  expect(target.pathname).toBe("/admin/oauth/authorize");
  expect(target.searchParams.get("client_id")).toBe("pilot-app");
  expect(target.searchParams.get("redirect_uri")).toBe(callback);
  expect(target.searchParams.get("scope")?.split(",").sort()).toEqual(["read_discounts", "read_products"]);
  expect(target.searchParams.has("client_secret")).toBe(false);
  expect(mocks.save).not.toHaveBeenCalled();
});

it("does not use the pilot application for another brand or another shop", async () => {
  expect(await start({ shop: "another-store.myshopify.com" })).toMatchObject({ status: 400 });
  mocks.brand.mockResolvedValueOnce(827);
  expect(await start({ shop: pilotShop })).toMatchObject({ status: 400 });
  expect(mocks.save).not.toHaveBeenCalled();
});

it("uses a dedicated My Store app for the 826 merchant connection without changing the public review app", async () => {
  enableSingleStoreApp();
  mocks.config.mockResolvedValue({ shop_domain: pilotShop, status: "revoked" });
  const result = await start();
  expect(result.status).toBe(200);
  const target = new URL(result.body.authorizeUrl);
  expect(target.hostname).toBe(singleStoreShop);
  expect(target.searchParams.get("client_id")).toBe("qa-my-store-app");
  expect(target.searchParams.get("scope")?.split(",").sort()).toEqual(["read_discounts", "read_products"]);
  expect(getShopifyOAuthApp(qaBrand)).toMatchObject({ clientId: "pilot-app", requiredShop: pilotShop });
  expect(await start({ shop: "another-store.myshopify.com" })).toMatchObject({ status: 400 });
  mocks.brand.mockResolvedValueOnce(827);
  expect(await start({ shop: singleStoreShop })).toMatchObject({ status: 400 });
});

it("lets 826 use the My Store test app on 4180 alongside the existing local brand", async () => {
  enableSingleStoreApp();
  vi.stubEnv("NODE_ENV", "development");
  vi.stubEnv("SHOPIFY_LOCAL_BRAND_ID", "824");
  vi.stubEnv("SHOPIFY_LOCAL_SHOP_DOMAIN", "other-qa.myshopify.com");
  vi.stubEnv("SHOPIFY_LOCAL_CLIENT_ID", "other-local-app");
  vi.stubEnv("SHOPIFY_LOCAL_CLIENT_SECRET", "other-local-secret");
  const result = await start();
  expect(result.status).toBe(200);
  const target = new URL(result.body.authorizeUrl);
  expect(target.hostname).toBe(singleStoreShop);
  expect(target.searchParams.get("client_id")).toBe("qa-my-store-app");
  expect(target.searchParams.get("redirect_uri")).toBe("http://127.0.0.1:4180/api/shopify/oauth/callback");
  expect(target.searchParams.get("scope")?.split(",").sort()).toEqual(["read_discounts", "read_products"]);
  expect(await start({ shop: "another-store.myshopify.com" })).toMatchObject({ status: 400 });
  expect(getShopifyOAuthApp(824)).toMatchObject({ clientId: "other-local-app", requiredShop: "other-qa.myshopify.com" });
});

it("keeps the regular global app available to other brands", () => {
  mocks.env.shopifyClientId = "public-app";
  mocks.env.shopifyClientSecret = "public-secret";
  vi.stubEnv("SHOPIFY_APP_INSTALL_URL", "https://apps.shopify.com/hommio-fixture");
  expect(getShopifyOAuthApp(827)).toMatchObject({ clientId: "public-app", requiredShop: null,
    installUrl: "https://apps.shopify.com/hommio-fixture" });
  expect(getShopifyOAuthApp(qaBrand)).toMatchObject({ clientId: "pilot-app", requiredShop: pilotShop, installUrl: null });
});

it.each([
  ["SHOPIFY_PILOT_CLIENT_SECRET", ""],
  ["SHOPIFY_PILOT_CLIENT_ID", ""],
  ["SHOPIFY_PILOT_SHOP_DOMAIN", "https://hommio-brand-hub-dev.myshopify.com.evil.example"],
  ["SHOPIFY_PILOT_SHOP_DOMAIN", "hommio-brand-hub-dev.myshopify.com/path"],
])("does not fall back to the global app for a pilot brand with invalid %s", async (key, value) => {
  mocks.env.shopifyClientId = "public-app";
  mocks.env.shopifyClientSecret = "public-secret";
  vi.stubEnv(key, value);
  expect(getShopifyOAuthApp(qaBrand)).toBeNull();
  expect(await start({ shop: pilotShop })).toMatchObject({ status: 400 });
});

it.each(["http://brandhub.hommio.ai", "https://brandhub.hommio.ai.evil.example", "https://brandhub.hommio.ai/extra"])(
  "does not enable the pilot on noncanonical host %s", async host => {
    mocks.env.shopifyAppHost = host;
    expect(await start()).toMatchObject({ status: 400 });
  },
);

it("leaves an existing connection to another shop untouched", async () => {
  mocks.config.mockResolvedValueOnce({ shop_domain: "another-store.myshopify.com", shopify_shop_id: "gid://shopify/Shop/123", status: "active" });
  expect(await start()).toMatchObject({ status: 409 });
  expect(mocks.save).not.toHaveBeenCalled();
});

it.each([
  { shop: pilotShop, clientId: "pilot-app", secret: "pilot-secret" },
  { shop: singleStoreShop, clientId: "qa-my-store-app", secret: "qa-my-store-secret" },
])("exchanges a signed callback for $shop with the corresponding app", async ({ shop, clientId, secret }) => {
  if (shop === singleStoreShop) {
    enableSingleStoreApp();
    mocks.config.mockResolvedValue({ shop_domain: pilotShop, status: "revoked" });
  }
  const target = new URL((await start()).body.authorizeUrl);
  const url = new URL(callback);
  const payload = `code=fixture&shop=${shop}&state=${target.searchParams.get("state")}`;
  url.search = `${payload}&hmac=${createHmac("sha256", secret).update(payload).digest("hex")}`;
  const fetchShopify = vi.fn()
    .mockResolvedValueOnce(Response.json({ access_token: "fixture-access", refresh_token: "fixture-refresh",
      expires_in: 3600, refresh_token_expires_in: 7776000, scope: "read_products,read_discounts" }))
    .mockResolvedValueOnce(Response.json({ data: { shop: {
      id: "gid://shopify/Shop/11", name: "Shopify test shop", myshopifyDomain: shop, plan: { displayName: "Dev" },
    } } }));
  vi.stubGlobal("fetch", fetchShopify);

  const res = response();
  await handleShopifyOAuthCallback(res as unknown as ServerResponse, url);
  expect(res.writeHead.mock.calls[0][1].Location).toContain("shopify_oauth=success");
  expect(fetchShopify.mock.calls[0][0]).toBe(`https://${shop}/admin/oauth/access_token`);
  expect(new URLSearchParams(fetchShopify.mock.calls[0][1].body).get("client_id")).toBe(clientId);
  expect(fetchShopify.mock.calls[1][0]).toBe(`https://${shop}/admin/api/2026-10/graphql.json`);
  expect(mocks.save).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ customerId: qaBrand, shopDomain: shop,
    shopifyAppClientId: clientId, scopes: ["read_products", "read_discounts"], apiVersion: "2026-10", status: "active" }));
});

it.each(["read_products", "read_products,read_discounts,write_discounts"])(
  "does not activate a pilot grant with unauthorized scope set %s", async scope => {
    const target = new URL((await start()).body.authorizeUrl);
    const url = new URL(callback);
    const payload = `code=fixture&shop=${pilotShop}&state=${target.searchParams.get("state")}`;
    url.search = `${payload}&hmac=${createHmac("sha256", "pilot-secret").update(payload).digest("hex")}`;
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({
      access_token: "fixture-access", refresh_token: "fixture-refresh",
      expires_in: 3600, refresh_token_expires_in: 7776000, scope,
    })));
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const res = response();
      await handleShopifyOAuthCallback(res as unknown as ServerResponse, url);
      expect(res.writeHead.mock.calls[0][1].Location).toContain("shopify_oauth=failed");
      expect(fetch).toHaveBeenCalledTimes(1);
      expect(mocks.save).not.toHaveBeenCalled();
      expect(mocks.storeSecret).not.toHaveBeenCalled();
    } finally {
      log.mockRestore();
    }
  },
);

it("lets two explicitly assigned workspaces connect in turn without changing other brands",async()=>{
  enableSingleStoreApp();
  vi.stubEnv("SHOPIFY_SINGLE_STORE_BRAND_ID","832");
  vi.stubEnv("SHOPIFY_SINGLE_STORE_ADDITIONAL_BRAND_IDS"," 833 ");
  vi.stubEnv("SHOPIFY_PUBLIC_INSTALL_WORKSPACES","1");
  vi.stubEnv("SHOPIFY_PUBLIC_INSTALL_ENABLED","1");
  for (const id of [832,833]) {
    mocks.brand.mockResolvedValue(id);
    const result=await start();
    const target=new URL(result.body.authorizeUrl);
    expect(target.hostname).toBe(singleStoreShop);
    expect(target.searchParams.get("client_id")).toBe("qa-my-store-app");
    expect(await start({shop:"another-store.myshopify.com"})).toMatchObject({status:400});
  }
  for(const id of [83,8330,834]){
    mocks.brand.mockResolvedValue(id);
    expect((await start()).body.authorizeUrl).toBe("https://admin.shopify.com/");
  }
  expect(mocks.save).not.toHaveBeenCalled();
});
