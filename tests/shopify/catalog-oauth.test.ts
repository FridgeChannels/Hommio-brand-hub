import { createHmac } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { Readable } from "node:stream";
import { afterEach, expect, it, vi } from "vitest";
import { resolveShopifyAdminToken, saveShopifyOfflineToken } from "../../src/shopify/admin-token.js";
import { consumeShopifyCouponRecovery, handleShopifyOAuthCallback, handleShopifyOAuthStart, handleShopifyOAuthInstall } from "../../src/api/shopify-oauth.js";

const mocks = vi.hoisted(() => ({ discover:vi.fn(), config: vi.fn(), brand: vi.fn(() => 824), save: vi.fn(), storeSecret: vi.fn(), resolveSecret: vi.fn(), guided: new Map<string, any>(), context: vi.fn(),
  complete: vi.fn(), begin: vi.fn(), finish: vi.fn(), sync: vi.fn() }));
vi.mock("../../src/services/shopify-quikr.js", () => ({fillShopifyQuikr: mocks.discover}));
vi.mock("../../src/repositories/customer-shopify-config.repo.js", () => ({
  getShopifyConfigByCustomerId: mocks.config,
  getShopifyConfigByShopDomain: async () => null,
  upsertShopifyConfig: mocks.save,
}));
vi.mock("../../src/api/tenant-context.js", () => ({
  assertRequestCanWriteConfig: async () => {},
  getRequestCustomerId: mocks.brand,
  requireCurrentCustomer: async () => ({ authUser: {id:"owner"} }),
}));
vi.mock("../../src/clients/secrets.client.js", async (importOriginal) => ({
  ...await importOriginal<typeof import("../../src/clients/secrets.client.js")>(),
  hasSecret: async () => true,
  storeSecret: mocks.storeSecret,
  resolveSecret: mocks.resolveSecret,
}));
vi.mock("../../src/api/admin-products.js", () => ({ syncAuthorizedShopifyCatalog: mocks.sync }));
vi.mock("../../src/repositories/setup-progress.repo.js", () => ({
  readSetupReturn: mocks.context,
  markSetupReturn: mocks.complete,
  startSetupAttempt: mocks.begin,
  saveGuidedShopifyState: async (state: string, customerId: number, shop: string, checklist: object) => {
    mocks.guided.set(state, { customerId, shop, checklist, createdAt: Date.now(), setup: false });
  },
  consumeGuidedShopifyState: async (state: string) => {
    const stored = mocks.guided.get(state);
    mocks.guided.delete(state);
    return stored;
  },
}));
vi.mock("../../src/config/env.js", () => ({ env: {
  nodeEnv: "development",
  shopifyClientId: "shared-test-app",
  shopifyClientSecret: "unit-test-shared",
  shopifyAppHost: "https://brand.example",
} }));
afterEach(() => { vi.unstubAllEnvs(); vi.clearAllMocks(); });

function oauthResponse() {
  const headers = new Map<string, unknown>();
  return {
    getHeader: (key: string) => headers.get(key),
    setHeader: (key: string, value: unknown) => headers.set(key, value),
    writeHead: vi.fn(), end: vi.fn(),
  };
}

it("reconnects only the saved shop from the coupon importer and returns there after authorization", async () => {
  const importPath = "/brand/resources/rewards/import/shopify";
  const shop = "qa-store.myshopify.com";
  vi.stubEnv("SHOPIFY_APP_INSTALL_URL", "https://apps.shopify.com/hommio-fixture");
  mocks.config.mockResolvedValue({ shop_domain:shop, status:"active", scopes:["read_products"] });
  const start = async (origin: string) => {
    const req = Object.assign(Readable.from([Buffer.from(JSON.stringify({returnTo:importPath}))]),{headers:{origin}});
    const response = oauthResponse();
    await handleShopifyOAuthStart(req as unknown as IncomingMessage,response as unknown as ServerResponse);
    return response;
  };
  const wrongHost=await start("http://127.0.0.1:4180");
  expect(wrongHost.writeHead.mock.calls[0][0]).toBe(409);
  const authorizedTarget = async () => {
    const response=await start("https://brand.example");
    expect(response.writeHead.mock.calls[0][0]).toBe(200);
    return new URL(JSON.parse(response.end.mock.calls[0][0]).authorizeUrl);
  };
  const target=await authorizedTarget();
  expect(target.hostname).toBe(shop);
  expect(target.searchParams.get("scope")?.split(",").sort()).toEqual(["read_discounts","read_products"]);
  expect(mocks.save).not.toHaveBeenCalled();

  const callback = async (state: string | null, expected: string, denial = false) => {
    const url = new URL("http://brand.example/api/shopify/oauth/callback");
    const signed = `${denial ? "error=access_denied" : "code=fixture"}&shop=${shop}&state=${state}`;
    url.search=signed+"&hmac="+createHmac("sha256","unit-test-shared").update(signed).digest("hex");
    const completed=oauthResponse();
    await handleShopifyOAuthCallback(completed as unknown as ServerResponse,url);
    expect(completed.writeHead.mock.calls[0][1].Location).toBe(importPath+"?shopify_oauth="+expected);
    return completed.writeHead.mock.calls[0][1]["Set-Cookie"] as string[];
  };
  const token = (scope: string) => Response.json({access_token:"fixture-access",refresh_token:"fixture-refresh",expires_in:3600,
    refresh_token_expires_in:7776000,scope});
  const fetchMock=vi.fn().mockResolvedValueOnce(token("read_products"))
    .mockResolvedValueOnce(token("read_products,read_discounts"))
    .mockResolvedValueOnce(Response.json({data:{shop:{id:"gid://shopify/Shop/824",name:"QA",myshopifyDomain:shop,plan:{displayName:"QA"}}}}));
  vi.stubGlobal("fetch",fetchMock);
  try{
    await callback(target.searchParams.get("state"),"denied",true);
    expect(fetchMock).not.toHaveBeenCalled();
    await callback((await authorizedTarget()).searchParams.get("state"),"missing_discount_scope");
    expect(mocks.save).not.toHaveBeenCalled();
    expect(mocks.storeSecret).not.toHaveBeenCalled();
    const cookies=await callback((await authorizedTarget()).searchParams.get("state"),"success");
    expect(mocks.discover).not.toHaveBeenCalled();
    const recoveryCookie=cookies.find(value=>value.startsWith("hommio_shopify_coupon_recovery="));
    expect(recoveryCookie).toContain("; Secure");
    const recovered={headers:{cookie:recoveryCookie?.split(";")[0]}} as IncomingMessage;
    expect(consumeShopifyCouponRecovery(recovered,827)).toBe(false);
    expect(consumeShopifyCouponRecovery(recovered,824)).toBe(true);
    expect(consumeShopifyCouponRecovery(recovered,824)).toBe(false);
    expect(mocks.save).toHaveBeenCalledOnce();
  }finally{vi.unstubAllGlobals();}
});

it("starts authorization for the saved shop without a typed domain or an early write", async () => {
  vi.stubEnv("SHOPIFY_APP_INSTALL_URL", "");
  mocks.config.mockResolvedValue({ shop_domain: "qa-store.myshopify.com", scopes: ["read_products"] });
  const response = oauthResponse();
  await handleShopifyOAuthStart(Readable.from([Buffer.from("{}")]) as IncomingMessage, response as unknown as ServerResponse);
  expect(response.writeHead.mock.calls[0][0]).toBe(200);
  expect(new URL(JSON.parse(response.end.mock.calls[0][0]).authorizeUrl).hostname).toBe("qa-store.myshopify.com");
  expect(mocks.save).not.toHaveBeenCalled();
});

it.each([false,true])("hands store selection to Shopify and returns to the originating flow (coupons: %s)", async couponImport => {
  const importPath="/brand/resources/rewards/import/shopify";
  vi.stubEnv("SHOPIFY_APP_INSTALL_URL", "https://apps.shopify.com/hommio-fixture");
  mocks.config.mockResolvedValue(null);
  const response = oauthResponse();
  const body=couponImport?{returnTo:importPath+"?connect=1"}:{};
  await handleShopifyOAuthStart(Readable.from([Buffer.from(JSON.stringify(body))]) as IncomingMessage, response as unknown as ServerResponse);
  expect(response.writeHead.mock.calls[0][0]).toBe(200);
  expect(JSON.parse(response.end.mock.calls[0][0])).toMatchObject({ mode: "choose_shop", authorizeUrl: "https://apps.shopify.com/hommio-fixture" });
  const cookie = (response.getHeader("Set-Cookie") as string[])[0].split(";")[0];
  const launch = new URL("https://brand.example/api/shopify/oauth/install");
  const signed = `shop=selected-shop.myshopify.com&timestamp=${Math.floor(Date.now() / 1000)}`;
  launch.search = signed + "&hmac=" + createHmac("sha256", "unit-test-shared").update(signed).digest("hex");
  for (const [brand, browserCookie] of [[825, cookie], [824, ""]] as const) {
    mocks.brand.mockReturnValueOnce(brand);
    const rejected = oauthResponse();
    await handleShopifyOAuthInstall({ headers: { cookie: browserCookie } } as IncomingMessage, rejected as unknown as ServerResponse, launch);
    expect(rejected.writeHead.mock.calls[0][1].Location).toContain("shopify_oauth=invalid_state");
  }
  const approved = oauthResponse();
  await handleShopifyOAuthInstall({ headers: { cookie } } as IncomingMessage, approved as unknown as ServerResponse, launch);
  const target = new URL(approved.writeHead.mock.calls[0][1].Location);
  expect(target.hostname).toBe("selected-shop.myshopify.com");
  expect(target.searchParams.get("state")).toBeTruthy();
  expect(mocks.save).not.toHaveBeenCalled();

  const callback = new URL("https://brand.example/api/shopify/oauth/callback");
  const grant = `code=test-grant&shop=${target.hostname}&state=${target.searchParams.get("state")}`;
  callback.search = grant + "&hmac=" + createHmac("sha256", "unit-test-shared").update(grant).digest("hex");
  vi.stubGlobal("fetch", vi.fn()
    .mockResolvedValueOnce(Response.json({
      access_token: "test-access", refresh_token: "test-refresh",
      expires_in: 3600, refresh_token_expires_in: 7776000, scope: couponImport?"read_products,read_discounts":"read_products",
    }))
    .mockResolvedValueOnce(Response.json({ data: { shop: {
      id: "gid://shopify/Shop/824", name: "Selected shop", myshopifyDomain: target.hostname, plan: { displayName: "Test" },
    } } })));
  try {
    const completed = oauthResponse();
    await handleShopifyOAuthCallback(completed as unknown as ServerResponse, callback);
    expect(mocks.save).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      reauthorized:true,
      customerId: 824, shopDomain: target.hostname, shopifyShopId: "gid://shopify/Shop/824", status: "active",
    }));
    expect(completed.writeHead.mock.calls[0][1].Location).toContain("shopify_oauth=success");
    if(couponImport)expect(completed.writeHead.mock.calls[0][1].Location).toBe(importPath+"?shopify_oauth=success");
    expect(mocks.sync).toHaveBeenCalledWith(824, target.hostname);
    expect(mocks.discover).toHaveBeenCalledExactlyOnceWith(824, target.hostname);
  } finally {
    vi.unstubAllGlobals();
  }
});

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

it("can restrict a local development-store grant to product reads without changing other brands", async () => {
  vi.stubEnv("NODE_ENV", "development");
  vi.stubEnv("SHOPIFY_LOCAL_BRAND_ID", "824");
  vi.stubEnv("SHOPIFY_LOCAL_SHOP_DOMAIN", "dev-store.myshopify.com");
  vi.stubEnv("SHOPIFY_LOCAL_CLIENT_ID", "local-test-app");
  vi.stubEnv("SHOPIFY_LOCAL_CLIENT_SECRET", "unit-test-only");
  vi.stubEnv("SHOPIFY_LOCAL_CATALOG_ONLY", "1");
  vi.stubEnv("SHOPIFY_APP_INSTALL_URL", "");
  mocks.config.mockResolvedValue(null);

  for (const brand of [824, 827]) {
    mocks.brand.mockReturnValueOnce(brand);
    const body = brand === 824 ? {} : { shop: "another-store.myshopify.com" };
    const response = oauthResponse();
    await handleShopifyOAuthStart(Readable.from([Buffer.from(JSON.stringify(body))]) as IncomingMessage,
      response as unknown as ServerResponse);
    expect(response.writeHead.mock.calls[0][0]).toBe(200);
    const target = new URL(JSON.parse(response.end.mock.calls[0][0]).authorizeUrl);
    if (brand === 824) {
      expect(target.hostname).toBe("dev-store.myshopify.com");
      expect(target.searchParams.get("scope")).toBe("read_products");
    } else {
      expect(target.searchParams.get("scope")?.split(",")).toContain("read_orders");
    }
  }
  expect(mocks.save).not.toHaveBeenCalled();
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


it.each(["saved store", "Shopify store selection"])(
  "restores the verified guided context once after %s, then starts a separate Shopify catalog sync", async (entry) => {
  const shop = "qa-store.myshopify.com";
  const token = "ff8fc94d-bc8a-4de1-94d6-f66c0f92a120";
  const context = { token, task_id:"shopify" };
  mocks.context.mockResolvedValue(context);
  mocks.begin.mockResolvedValue(mocks.finish);
  mocks.sync.mockResolvedValue(3);
  mocks.config.mockResolvedValue({ shop_domain:shop, scopes:["read_products"] });
  const useStoreSelection = entry === "Shopify store selection";
  vi.stubEnv("SHOPIFY_APP_INSTALL_URL", useStoreSelection ? "https://apps.shopify.com/hommio-fixture" : "");
  const req = Readable.from([Buffer.from(JSON.stringify({
    returnTo:"/brand/setup-status?source=setup_checklist&task_id=shopify&setup_context="+token,
  }))]) as IncomingMessage;
  const response = oauthResponse();
  await handleShopifyOAuthStart(req,response as unknown as ServerResponse);
  let authorization = JSON.parse(response.end.mock.calls[0][0]).authorizeUrl;
  if (useStoreSelection) {
    expect(authorization).toBe("https://apps.shopify.com/hommio-fixture");
    const cookie = (response.getHeader("Set-Cookie") as string[])[0].split(";")[0];
    const launch = new URL("https://brand.example/api/shopify/oauth/install");
    const signedLaunch = `shop=${shop}&timestamp=${Math.floor(Date.now() / 1000)}`;
    launch.search = signedLaunch + "&hmac=" + createHmac("sha256","unit-test-shared").update(signedLaunch).digest("hex");
    const install = oauthResponse();
    await handleShopifyOAuthInstall({headers:{cookie}} as IncomingMessage,install as unknown as ServerResponse,launch);
    authorization = install.writeHead.mock.calls[0][1].Location;
  }
  const state = new URL(authorization).searchParams.get("state");
  expect(state).toMatch(/^g_[0-9a-f]{48}$/);
  expect(mocks.context).toHaveBeenCalledWith(824,"dtc","owner",token);
  const callback = new URL("http://127.0.0.1:4180/api/shopify/oauth/callback");
  const signed = `code=test-code&shop=${shop}&state=${state}`;
  callback.search = signed + "&hmac=" + createHmac("sha256","unit-test-shared").update(signed).digest("hex");
  const transport = vi.fn()
    .mockResolvedValueOnce(Response.json({access_token:"test-access",refresh_token:"test-refresh",
      expires_in:3600,refresh_token_expires_in:7776000,scope:"read_products"}))
    .mockResolvedValueOnce(Response.json({data:{shop:{id:"gid://shopify/Shop/1",name:"QA Store",myshopifyDomain:shop,
      email:"qa@example.test",currencyCode:"USD",plan:{displayName:"Test"}}}}));
  vi.stubGlobal("fetch",transport);
  try {
    const redirect = {writeHead:vi.fn(),end:vi.fn()};
    await handleShopifyOAuthCallback(redirect as unknown as ServerResponse,callback);
    expect(redirect.writeHead).toHaveBeenCalledWith(302, expect.objectContaining({
      Location: "/brand/setup-status?setup_context=" + token,
      "Set-Cookie": expect.stringContaining("hommio_channel=dtc"),
      "Cache-Control": "private, no-store",
    }));
    expect(mocks.complete).toHaveBeenCalledWith(824,context,{});
    expect(mocks.begin).toHaveBeenCalledWith(824,"dtc","products",token);
    expect(mocks.sync).toHaveBeenCalledWith(824,shop);
    await vi.waitFor(() => expect(mocks.finish).toHaveBeenCalledWith("succeeded"));
    const replay = {writeHead:vi.fn(),end:vi.fn()};
    await handleShopifyOAuthCallback(replay as unknown as ServerResponse,callback);
    expect(replay.writeHead.mock.calls[0][1].Location).toContain("shopify_oauth=invalid_state");
    expect(mocks.sync).toHaveBeenCalledTimes(1);
    expect(transport).toHaveBeenCalledTimes(2);
  } finally {
    vi.unstubAllGlobals();
  }
});
