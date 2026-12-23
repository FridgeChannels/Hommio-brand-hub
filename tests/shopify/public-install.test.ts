import { createHmac } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { Readable } from "node:stream";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { handleShopifyOAuthInstall, handleShopifyOAuthStart } from "../../src/api/shopify-oauth.js";
import { handleShopifyPublicCallback, handleShopifyPublicConfirm } from "../../src/api/shopify-public-install.js";
import { AuthError } from "../../src/lib/auth/errors.js";
import { getShopifyMerchantOAuthApp } from "../../src/lib/shopify-oauth-app.js";

const mock = vi.hoisted(() => ({ discover:vi.fn(),
  host: "https://brand.example",
  current: vi.fn(), getBrand: vi.fn(), getShop: vi.fn(), bind: vi.fn(), exchange: vi.fn(),
  save: vi.fn(), remove: vi.fn(), shopInfo: vi.fn(),
  provision: vi.fn(), lookup: vi.fn(), signIn: vi.fn(), sync: vi.fn(),
}));
vi.mock("../../src/services/shopify-quikr.js", () => ({fillShopifyQuikr: mock.discover}));
vi.mock("../../src/repositories/brand-identity.repo.js", () => ({ readBrandDisplayName: vi.fn(async () => "Configured <QA>") }));
vi.mock("../../src/api/shopify-workspace.js", () => ({
  createShopWorkspace: mock.provision, findShopWorkspace: mock.lookup, signInShopWorkspace: mock.signIn,
}));
vi.mock("../../src/api/admin-products.js", () => ({ syncAuthorizedShopifyCatalog: mock.sync }));
vi.mock("../../src/config/env.js", () => ({ env: {
  nodeEnv: "production", get shopifyAppHost() { return mock.host; },
  shopifyClientId: "public-app", shopifyClientSecret: "unit-test-secret",
} }));
vi.mock("../../src/api/tenant-context.js", () => ({
  requireCurrentCustomer: mock.current,
  assertRequestCanWriteConfig: vi.fn(), getRequestCustomerId: vi.fn(() => 44),
}));
vi.mock("../../src/repositories/customer-shopify-config.repo.js", () => ({
  getShopifyConfigByCustomerId: mock.getBrand, getShopifyConfigByShopDomain: mock.getShop,
  bindPublicShopifyConfig: mock.bind,
}));
vi.mock("../../src/shopify/admin-token.js", () => ({
  requestShopifyOfflineToken: mock.exchange, saveShopifyOfflineToken: mock.save,
}));
vi.mock("../../src/shopify/shop.api.js", () => ({ fetchShopInfo: mock.shopInfo }));
vi.mock("../../src/clients/secrets.client.js", async (original) => ({
  ...await original<typeof import("../../src/clients/secrets.client.js")>(), deleteSecret: mock.remove,
}));

const confirmPath = "/api/shopify/oauth/public/confirm";
const callbackPath = "/api/shopify/oauth/public/callback";
const origin = "https://brand.example";
const secret = "unit-test-secret";
let storeCount = 0;

function shop() { return `review-store-${++storeCount}.myshopify.com`; }

function signed(path: string, parameters: Record<string, string>) {
  const url = new URL(path, origin);
  const fields: Record<string, string> = { timestamp: String(Math.floor(Date.now() / 1000)), ...parameters };
  const message = Object.keys(fields).sort().map((key) => `${key}=${fields[key]}`).join("&");
  url.search = new URLSearchParams({ ...fields, hmac: createHmac("sha256", secret).update(message).digest("hex") }).toString();
  return url;
}

function response() {
  const headers = new Map<string, unknown>();
  const data = { status: 0, text: "", headers };
  return { data, res: {
    getHeader: (key: string) => headers.get(key.toLowerCase()),
    setHeader: (key: string, value: unknown) => headers.set(key.toLowerCase(), value),
    writeHead: (status: number, next: Record<string, unknown> = {}) => {
      data.status = status;
      for (const [key, value] of Object.entries(next)) headers.set(key.toLowerCase(), value);
    },
    end: (text?: string) => { data.text = text ?? ""; },
  } as unknown as ServerResponse };
}

function request(method = "GET", cookie = "", token?: string, requestOrigin = origin) {
  const body = token ? [Buffer.from(new URLSearchParams({ confirmation: token }).toString())] : [];
  return Object.assign(Readable.from(body), { method, headers: {
    cookie, ...(method === "POST" ? { origin: requestOrigin, "content-type": "application/x-www-form-urlencoded" } : {}),
  } }) as unknown as IncomingMessage;
}

function operator(id = 44, userId = "auth-44") {
  return { authUser: { id: userId }, customer: { id, nickname: "Brand <QA>", email: "operations@example.test", status: 1, product_line: "dtc" } };
}

beforeEach(() => {
  mock.host = origin;
  vi.stubEnv("SHOPIFY_PUBLIC_INSTALL_ENABLED", "1");
  vi.stubEnv("SHOPIFY_PUBLIC_INSTALL_REQUIRED_SHOP", "");
  vi.stubEnv("SHOPIFY_PUBLIC_INSTALL_REQUIRED_BRAND_ID", "");
  vi.stubEnv("SHOPIFY_PUBLIC_INSTALL_REVIEW_AUTH_ONLY", "");
  vi.stubEnv("SHOPIFY_PUBLIC_INSTALL_WORKSPACES", "");
  mock.sync.mockResolvedValue(1);
  mock.current.mockResolvedValue(null);
  mock.getBrand.mockResolvedValue(null);
  mock.getShop.mockResolvedValue(null);
  mock.bind.mockResolvedValue(true);
  mock.exchange.mockImplementation(async (domain) => ({
    bundle: { shop: domain, clientId: "public-app", accessToken: "access-must-stay-private", refreshToken: "refresh-must-stay-private", expiresAt: Date.now() + 3600000, refreshExpiresAt: Date.now() + 7200000 },
    scopes: ["read_products", "read_discounts"],
  }));
  mock.shopInfo.mockImplementation(async (domain) => ({ id: "gid://shopify/Shop/778", name: "Shop <QA>", myshopifyDomain: domain }));
});
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); vi.resetAllMocks(); });

async function launch(domain: string) {
  const out = response();
  await handleShopifyOAuthInstall(request(), out.res, signed("/api/shopify/oauth/install", { shop: domain }));
  return out.data;
}

function session(data: ReturnType<typeof response>["data"]) {
  const url = new URL(String(data.headers.get("location")));
  const cookies = data.headers.get("set-cookie") as string[];
  expect(cookies[0]).toMatch(/HttpOnly; Secure; SameSite=lax/i);
  return { url, cookie: cookies[0].split(";")[0] };
}

async function grant(domain: string, cookie: string, state: string) {
  const out = response();
  await handleShopifyPublicCallback(request("GET", cookie), out.res, signed(callbackPath, {
    shop: domain, code: "private-callback-code", state,
  }));
  return out.data;
}

async function confirm(cookie: string, method = "GET", token?: string, requestOrigin?: string) {
  const out = response();
  await handleShopifyPublicConfirm(request(method, cookie, token, requestOrigin), out.res);
  return out.data;
}

async function claimable() {
  const domain = shop();
  const { url, cookie } = session(await launch(domain));
  const granted = await grant(domain, cookie, url.searchParams.get("state")!);
  expect(granted.status).toBe(303);
  mock.current.mockResolvedValue(operator());
  const review = await confirm(cookie);
  const token = /name="confirmation" value="([a-zA-Z0-9_-]+)"/.exec(review.text)?.[1];
  expect(token).toBeTruthy();
  return { domain, cookie, token: token! };
}

it("keeps the pilot, app reviewer and merchant test workspaces confined to their own stores", async () => {
  const qaShop = shop();
  const reviewShop = shop();
  const merchantShop = shop();
  mock.host = "https://brandhub.hommio.ai";
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("SHOPIFY_PILOT_BRAND_ID", "44");
  vi.stubEnv("SHOPIFY_PILOT_SHOP_DOMAIN", qaShop);
  vi.stubEnv("SHOPIFY_PILOT_CLIENT_ID", "public-app");
  vi.stubEnv("SHOPIFY_PILOT_CLIENT_SECRET", secret);
  vi.stubEnv("SHOPIFY_PUBLIC_INSTALL_REQUIRED_BRAND_ID", "44");
  vi.stubEnv("SHOPIFY_PUBLIC_INSTALL_REQUIRED_SHOP", qaShop);
  vi.stubEnv("SHOPIFY_REVIEW_BRAND_ID", "45");
  vi.stubEnv("SHOPIFY_REVIEW_SHOP_DOMAIN", reviewShop);
  vi.stubEnv("SHOPIFY_MERCHANT_QA_BRAND_ID", "46");
  vi.stubEnv("SHOPIFY_MERCHANT_QA_SHOP_DOMAIN", merchantShop);

  expect((await launch(shop())).status).toBe(401);
  for (const [domain, brand, other] of [[qaShop, 44, 45], [reviewShop, 45, 46], [merchantShop, 46, 44]] as const) {
    const started = await launch(domain);
    expect(started.status).toBe(302);
    const { url, cookie } = session(started);
    expect((await grant(domain, cookie, url.searchParams.get("state")!)).status).toBe(303);
    mock.current.mockResolvedValue(operator(other, `auth-${other}`));
    expect((await confirm(cookie)).status).toBe(403);
    mock.current.mockResolvedValue(operator(brand, `auth-${brand}`));
    const step = await confirm(cookie);
    expect(step.status).toBe(200);
    const token = /name="confirmation" value="([a-zA-Z0-9_-]+)"/.exec(step.text)![1];
    expect((await confirm(cookie, "POST", token, mock.host)).status).toBe(303);
    expect(mock.bind).toHaveBeenLastCalledWith(expect.objectContaining({ customerId: brand, shopDomain: domain }), null);
  }
  vi.stubEnv("SHOPIFY_MERCHANT_QA_BRAND_ID", "45");
  expect((await launch(shop())).status).toBe(503);
  vi.stubEnv("SHOPIFY_MERCHANT_QA_BRAND_ID", "46");
  vi.stubEnv("SHOPIFY_REVIEW_SHOP_DOMAIN", qaShop);
  expect((await launch(shop())).status).toBe(503);
});

it("completes genuine review-mode OAuth for an unregistered shop without retaining access or claiming a workspace", async () => {
  const qaShop = shop();
  const unregistered = shop();
  mock.host = "https://brandhub.hommio.ai";
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("SHOPIFY_PILOT_BRAND_ID", "44");
  vi.stubEnv("SHOPIFY_PILOT_SHOP_DOMAIN", qaShop);
  vi.stubEnv("SHOPIFY_PILOT_CLIENT_ID", "public-app");
  vi.stubEnv("SHOPIFY_PILOT_CLIENT_SECRET", secret);
  vi.stubEnv("SHOPIFY_PUBLIC_INSTALL_REQUIRED_BRAND_ID", "44");
  vi.stubEnv("SHOPIFY_PUBLIC_INSTALL_REQUIRED_SHOP", qaShop);
  vi.stubEnv("SHOPIFY_PUBLIC_INSTALL_REVIEW_AUTH_ONLY", "1");

  const forged = response();
  const altered = signed("/api/shopify/oauth/install", { shop: qaShop });
  altered.searchParams.set("shop", unregistered);
  await handleShopifyOAuthInstall(request(), forged.res, altered);
  expect(forged.data.status).toBe(401);

  const started = await launch(unregistered);
  expect(started.status).toBe(302);
  const { url, cookie } = session(started);
  expect(url.hostname).toBe(unregistered);
  const state = url.searchParams.get("state")!;
  expect((await grant(unregistered, "", state)).status).toBe(401);
  expect((await grant(qaShop, cookie, state)).status).toBe(401);
  expect(mock.exchange).not.toHaveBeenCalled();
  const callback = await grant(unregistered, cookie, state);
  expect(callback.status).toBe(303);
  expect(callback.headers.get("location")).toBe(confirmPath);
  expect(mock.exchange).toHaveBeenCalledExactlyOnceWith(unregistered, expect.anything(), { code: "private-callback-code", expiring: "1" });
  expect((await grant(unregistered, cookie, state)).status).toBe(401);
  const page = await confirm(cookie);
  expect(page.status).toBe(200);
  expect(page.text).toContain("Shopify authorization complete");
  expect(page.text).toContain("activate your Brand Hub workspace");
  expect(page.text).not.toMatch(/confirmation"|private-callback-code|access-must-stay-private|refresh-must-stay-private/);
  expect((await confirm(cookie, "POST", "x".repeat(43), mock.host)).status).toBe(403);
  for (const readOrWrite of [mock.current, mock.getShop, mock.getBrand, mock.shopInfo, mock.save, mock.bind]) {
    expect(readOrWrite).not.toHaveBeenCalled();
  }

  const bad = shop();
  const auth = session(await launch(bad));
  mock.exchange.mockResolvedValueOnce({ scopes: ["read_products", "write_discounts"] });
  expect((await grant(bad, auth.cookie, auth.url.searchParams.get("state")!)).status).toBe(403);
  expect((await confirm(auth.cookie)).status).toBe(401);
});

function enableStoreWorkspaces() {
  mock.host = "https://brandhub.hommio.ai";
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("SHOPIFY_PILOT_BRAND_ID", "44");
  vi.stubEnv("SHOPIFY_PILOT_SHOP_DOMAIN", "demo.myshopify.com");
  vi.stubEnv("SHOPIFY_PILOT_CLIENT_ID", "public-app");
  vi.stubEnv("SHOPIFY_PILOT_CLIENT_SECRET", secret);
  vi.stubEnv("SHOPIFY_PUBLIC_INSTALL_REQUIRED_BRAND_ID", "44");
  vi.stubEnv("SHOPIFY_PUBLIC_INSTALL_REQUIRED_SHOP", "demo.myshopify.com");
  vi.stubEnv("SHOPIFY_PUBLIC_INSTALL_WORKSPACES", "1");
}

it("connects a fresh signed shop to its own workspace even with a demo session", async () => {
  enableStoreWorkspaces();
  mock.current.mockResolvedValue(operator(44));
  const domain = shop();
  const first = session(await launch(domain));
  expect((await grant(domain, first.cookie, first.url.searchParams.get("state")!)).status).toBe(303);
  const page = await confirm(first.cookie);
  expect(page.text).toContain(domain);
  expect(page.text).not.toContain("Brand &lt;QA&gt;");
  expect(mock.provision).not.toHaveBeenCalled();
  const token = /name="confirmation" value="([a-zA-Z0-9_-]+)"/.exec(page.text)![1];
  expect((await confirm(first.cookie, "POST", token, "https://other.example")).status).toBe(403);
  expect(mock.provision).not.toHaveBeenCalled();
  const workspace = { customerId: 90, authUserId: "auth-90", email: "qa@example.invalid", shopId: "gid://shopify/Shop/778" };
  mock.provision.mockResolvedValue(workspace);
  const result = await confirm(first.cookie, "POST", token, mock.host);
  expect(result.status).toBe(303);
  expect(mock.bind).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ customerId: 90, shopDomain: domain }), null);
  expect(mock.signIn).toHaveBeenCalledWith(expect.anything(), expect.anything(), workspace);
  expect(mock.bind).toHaveBeenCalledBefore(mock.signIn);
  expect(mock.sync).toHaveBeenCalledWith(90, domain);
  expect((await confirm(first.cookie, "POST", token, mock.host)).status).toBe(401);
  expect(getShopifyMerchantOAuthApp(90, domain, "public-app")?.requestedScopes).toEqual(["read_products","read_discounts"]);
});

it("requires a new matching shop grant before signing back into the store workspace", async () => {
  enableStoreWorkspaces();
  const domain = shop();
  const owner = { customer_id: 90, shop_domain: domain, shopify_shop_id: "gid://shopify/Shop/778",
    status: "active", auth_type: "oauth", shopify_app_client_id: "public-app", access_token_ref: "saved" };
  mock.getShop.mockResolvedValue(owner);
  mock.getBrand.mockResolvedValue(owner);
  mock.lookup.mockResolvedValue({ customerId: 90, authUserId: "auth-90", email: "qa@example.invalid", shopId: owner.shopify_shop_id });
  const first = session(await launch(domain));
  expect((await grant(domain, first.cookie, first.url.searchParams.get("state")!)).status).toBe(303);
  const page = await confirm(first.cookie);
  const token = /name="confirmation" value="([a-zA-Z0-9_-]+)"/.exec(page.text)![1];
  mock.shopInfo.mockResolvedValueOnce({ id: "gid://shopify/Shop/999", myshopifyDomain: domain });
  expect((await confirm(first.cookie, "POST", token, mock.host)).status).toBe(409);
  expect(mock.provision).not.toHaveBeenCalled();
  expect(mock.signIn).not.toHaveBeenCalled();
  expect(mock.bind).not.toHaveBeenCalled();
  expect(mock.discover).not.toHaveBeenCalled();
});

it("redirects a real unauthenticated workspace request to the sign-in step", async () => {
  mock.current.mockRejectedValue(new AuthError("Unauthorized"));
  const domain = shop();
  const first = session(await launch(domain));
  await grant(domain, first.cookie, first.url.searchParams.get("state")!);
  expect((await confirm(first.cookie)).headers.get("location")).toBe("/login?next=%2Fapi%2Fshopify%2Foauth%2Fpublic%2Fconfirm");
});

it.each(["active", "revoked"])("reopens only the verified store workspace for a %s binding", async status => {
  enableStoreWorkspaces();
  const domain = shop();
  const workspace = { customerId: 90, authUserId: "auth-90", email: "qa@example.invalid", shopId: "gid://shopify/Shop/778" };
  const owner = { customer_id: 90, shop_domain: domain, auth_type: "oauth", access_token_ref: "saved", status,
    shopify_shop_id: status === "active" ? workspace.shopId : null,
    shopify_app_client_id: status === "active" ? "public-app" : null };
  mock.getShop.mockResolvedValue(owner);
  mock.getBrand.mockResolvedValue(owner);
  mock.lookup.mockResolvedValue(workspace);
  mock.current.mockResolvedValue(operator(44));
  const first = session(await launch(domain));
  expect((await grant(domain, first.cookie, first.url.searchParams.get("state")!)).status).toBe(303);
  expect(mock.exchange).not.toHaveBeenCalled();
  const page = await confirm(first.cookie);
  expect(page.text).toContain("Open workspace");
  const token = /name="confirmation" value="([a-zA-Z0-9_-]+)"/.exec(page.text)![1];
  expect((await confirm(first.cookie, "POST", token, mock.host)).status).toBe(303);
  expect(mock.bind).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ customerId: 90, shopDomain: domain }), owner);
  expect(mock.provision).not.toHaveBeenCalled();
  expect(mock.signIn).toHaveBeenCalledWith(expect.anything(), expect.anything(), workspace);
  expect(mock.sync).toHaveBeenCalledExactlyOnceWith(90, domain);
});

it("starts Shopify authentication before Brand Hub sign-in and binds only on explicit same-browser confirmation", async () => {
  const domain = shop();
  const started = await launch(domain);
  expect(started.status).toBe(302);
  const { url, cookie } = session(started);
  expect(url.hostname).toBe(domain);
  expect(url.searchParams.get("scope")).toBe("read_products,read_discounts");
  expect(url.searchParams.get("redirect_uri")).toBe(origin + callbackPath);
  expect(mock.current).not.toHaveBeenCalled();

  const state = url.searchParams.get("state")!;
  expect((await grant(domain, "", state)).status).toBe(401);
  const callback = await grant(domain, cookie, state);
  expect(callback.status).toBe(303);
  expect(callback.headers.get("location")).toBe(confirmPath);
  expect(mock.exchange).toHaveBeenCalledExactlyOnceWith(domain, expect.anything(), { code: "private-callback-code", expiring: "1" });
  expect(mock.bind).not.toHaveBeenCalled();
  expect(mock.discover).not.toHaveBeenCalled();
  expect((await grant(domain, cookie, state)).status).toBe(401);

  const signIn = await confirm(cookie);
  expect(signIn.headers.get("location")).toBe("/login?next=%2Fapi%2Fshopify%2Foauth%2Fpublic%2Fconfirm");
  mock.current.mockResolvedValue(operator());
  const review = await confirm(cookie);
  expect(review.status).toBe(200);
  expect(review.headers.get("referrer-policy")).toBe("same-origin");
  expect(review.text).toContain('<img src="/brand-ui-assets/shopify-logo.png" alt="" aria-hidden="true">Shopify');
  expect(review.text).toContain("Configured &lt;QA&gt;");
  expect(review.text).not.toContain("Brand &lt;QA&gt;");
  expect(review.text).toContain("Shop &lt;QA&gt;");
  expect(review.text).not.toMatch(/private-callback-code|must-stay-private|unit-test-secret/);
  const token = /name="confirmation" value="([a-zA-Z0-9_-]+)"/.exec(review.text)![1];
  const result = await confirm(cookie, "POST", token);
  expect(result.status).toBe(303);
  expect(result.headers.get("location")).toBe("/brand/settings/integrations/shopify?shopify_oauth=success");
  expect(mock.bind).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ customerId: 44, shopDomain: domain, shopifyAppClientId: "public-app" }), null);
  expect(mock.save).toHaveBeenCalledBefore(mock.bind);
  expect(mock.discover).toHaveBeenCalledExactlyOnceWith(44, domain);
  expect((await confirm(cookie, "POST", token)).status).toBe(401);
});

it("rejects stale, duplicate and replayed launches, and keeps the explicit disable switch", async () => {
  const domain = shop();
  const out = response();
  const stale = signed("/api/shopify/oauth/install", { shop: domain, timestamp: "5" });
  await handleShopifyOAuthInstall(request(), out.res, stale);
  expect(out.data.status).toBe(401);
  const duplicate = signed("/api/shopify/oauth/install", { shop: domain });
  duplicate.searchParams.append("shop", domain);
  await handleShopifyOAuthInstall(request(), out.res, duplicate);
  expect(out.data.status).toBe(401);
  const entry = signed("/api/shopify/oauth/install", { shop: domain });
  await handleShopifyOAuthInstall(request(), out.res, entry);
  expect(out.data.status).toBe(302);
  await handleShopifyOAuthInstall(request(), out.res, entry);
  expect(out.data.status).toBe(409);
  vi.stubEnv("SHOPIFY_PUBLIC_INSTALL_ENABLED", "0");
  expect((await confirm("")).status).toBe(404);
});

it("does not use the public launch for the existing Brand Hub Connect session", async () => {
  vi.stubEnv("SHOPIFY_APP_INSTALL_URL", "https://apps.shopify.com/hommio-test");
  const start = response();
  await handleShopifyOAuthStart(request("POST"), start.res);
  expect(start.data.status).toBe(200);
  const cookies = start.data.headers.get("set-cookie") as string[];
  const previousSession = cookies[0].split(";")[0];
  expect(previousSession).toMatch(/^hommio_shopify_install=/);
  const installed = response();
  const domain = shop();
  await handleShopifyOAuthInstall(request("GET", previousSession), installed.res,
    signed("/api/shopify/oauth/install", { shop: domain }));
  const authorization = new URL(String(installed.data.headers.get("location")));
  expect(authorization.hostname).toBe(domain);
  expect(authorization.searchParams.get("redirect_uri")).toBe(origin + "/api/shopify/oauth/callback");
  expect(installed.data.headers.get("set-cookie")).toBeUndefined();
});

it("rejects a forged launch, expired browser session, and incomplete pilot constraint", async () => {
  const domain = shop();
  const invalid = signed("/api/shopify/oauth/install", { shop: domain });
  invalid.searchParams.set("timestamp", "1234567890");
  const out = response();
  await handleShopifyOAuthInstall(request(), out.res, invalid);
  expect(out.data.status).toBe(401);
  const { url, cookie } = session(await launch(domain));
  const later = Date.now() + 600_001;
  vi.spyOn(Date, "now").mockReturnValue(later);
  expect((await grant(domain, cookie, url.searchParams.get("state")!)).status).toBe(401);
  expect(mock.exchange).not.toHaveBeenCalled();
  vi.stubEnv("SHOPIFY_PUBLIC_INSTALL_REQUIRED_BRAND_ID", "44");
  expect((await launch(shop())).status).toBe(503);
});

it("does not accept a changed operator, a foreign script origin or a store already reserved by another workspace", async () => {
  const { cookie, token, domain } = await claimable();
  expect((await confirm(cookie, "POST", token, "https://other.example")).status).toBe(403);
  mock.current.mockResolvedValue(operator(45, "auth-45"));
  expect((await confirm(cookie, "POST", token)).status).toBe(403);
  expect((await confirm(cookie)).status).toBe(403);
  mock.current.mockResolvedValue(operator());
  mock.getShop.mockResolvedValue({ customer_id: 12, shop_domain: domain, status: "revoked" });
  expect((await confirm(cookie, "POST", token)).status).toBe(409);
  expect(mock.bind).not.toHaveBeenCalled();
  expect(mock.discover).not.toHaveBeenCalled();
  expect(mock.save).not.toHaveBeenCalled();
});

it("cleans up only the newly staged credential when another claim wins the database write", async () => {
  const { cookie, token } = await claimable();
  mock.bind.mockResolvedValue(false);
  expect((await confirm(cookie, "POST", token)).status).toBe(409);
  const reference = mock.save.mock.calls[0][0];
  expect(reference).toMatch(/^SHOPIFY_TOKEN_REF_44_/);
  expect(mock.remove).toHaveBeenCalledExactlyOnceWith(reference);
});

it("does not rotate an existing store’s Shopify grant before the current owning workspace approves", async () => {
  const domain = shop();
  const { url, cookie } = session(await launch(domain));
  const existing = {
    customer_id: 44, shop_domain: domain, shopify_shop_id: "gid://shopify/Shop/778", shop_name: "Current store",
    status: "active", auth_type: "oauth", shopify_app_client_id: "public-app", access_token_ref: "current-access",
  };
  mock.getShop.mockResolvedValue(existing);
  mock.getBrand.mockResolvedValue(existing);
  expect((await grant(domain, cookie, url.searchParams.get("state")!)).status).toBe(303);
  expect(mock.exchange).not.toHaveBeenCalled();
  mock.current.mockResolvedValue(operator(45, "auth-45"));
  expect((await confirm(cookie)).status).toBe(403);
  expect(mock.exchange).not.toHaveBeenCalled();
  mock.current.mockResolvedValue(operator());
  const review = await confirm(cookie);
  const token = /name="confirmation" value="([a-zA-Z0-9_-]+)"/.exec(review.text)![1];
  expect((await confirm(cookie, "POST", token)).status).toBe(303);
  expect(mock.exchange).toHaveBeenCalledExactlyOnceWith(domain, expect.anything(), { code: "private-callback-code", expiring: "1" });
  expect(mock.bind).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ customerId: 44, shopDomain: domain }), existing);
});

it("does not start a second token exchange for a store with another active claim", async () => {
  const domain = shop();
  const first = session(await launch(domain));
  const secondResponse = response();
  await handleShopifyOAuthInstall(request(), secondResponse.res, signed("/api/shopify/oauth/install", { shop: domain, host: "shopify-host" }));
  const second = session(secondResponse.data);
  expect((await grant(domain, first.cookie, first.url.searchParams.get("state")!)).status).toBe(303);
  expect((await grant(domain, second.cookie, second.url.searchParams.get("state")!)).status).toBe(409);
  expect(mock.exchange).toHaveBeenCalledTimes(1);
});

it("keeps the store claimed while an overlapping confirmation prepares the credential", async () => {
  const first = await claimable();
  const secondResponse = response();
  await handleShopifyOAuthInstall(request(), secondResponse.res,
    signed("/api/shopify/oauth/install", { shop: first.domain, host: "second-window" }));
  const second = session(secondResponse.data);
  let resume!: () => void;
  const blocked = new Promise<void>((done) => { resume = done; });
  mock.save.mockImplementationOnce(() => blocked);
  const confirmations = [confirm(first.cookie, "POST", first.token), confirm(first.cookie, "POST", first.token)];
  try {
    expect((await Promise.race(confirmations)).status).toBe(401);
    await vi.waitFor(() => expect(mock.save).toHaveBeenCalledTimes(1));
    expect((await grant(first.domain, second.cookie, second.url.searchParams.get("state")!)).status).toBe(409);
  } finally {
    resume();
    await Promise.all(confirmations);
  }
});

it("fails closed on a wider grant or an unexpected Shopify shop", async () => {
  for (const problem of ["scope", "shop"]) {
    const domain = shop();
    const { url, cookie } = session(await launch(domain));
    if (problem === "scope") {
      mock.exchange.mockResolvedValueOnce({ bundle: { accessToken: "unexpected" }, scopes: ["read_products", "read_discounts", "read_customers"] });
    } else {
      mock.shopInfo.mockResolvedValueOnce({ id: "gid://shopify/Shop/1", myshopifyDomain: shop() });
    }
    expect((await grant(domain, cookie, url.searchParams.get("state")!)).status).toBe(403);
    expect((await confirm(cookie)).status).toBe(401);
  }
  expect(mock.save).not.toHaveBeenCalled();
});

it.each(["https://apps.shopify.com/hommio-test", ""])("starts empty production workspaces through Shopify and validates their signed return (%s)", async listing => {
  mock.host = "https://brandhub.hommio.ai";
  vi.stubEnv("NODE_ENV","production");
  vi.stubEnv("SHOPIFY_PUBLIC_INSTALL_WORKSPACES","1");
  vi.stubEnv("SHOPIFY_PILOT_CLIENT_ID","public-app");
  vi.stubEnv("SHOPIFY_PILOT_CLIENT_SECRET",secret);
  vi.stubEnv("SHOPIFY_APP_INSTALL_URL",listing);
  const start = response();
  await handleShopifyOAuthStart(request("POST"), start.res);
  expect(start.data.status).toBe(200);
  expect(JSON.parse(start.data.text)).toEqual({mode:"choose_shop",authorizeUrl:listing || "https://admin.shopify.com/"});
  const cookie = (start.data.headers.get("set-cookie") as string[])[0].split(";")[0];
  const domain = shop();
  const installed = response();
  await handleShopifyOAuthInstall(request("GET",cookie),installed.res,signed("/api/shopify/oauth/install",{shop:domain}));
  const auth = new URL(String(installed.data.headers.get("location")));
  expect(auth.hostname).toBe(domain);
  expect(auth.searchParams.get("scope")).toBe("read_products,read_discounts");
  expect(auth.searchParams.get("redirect_uri")).toBe(mock.host+"/api/shopify/oauth/callback");
  expect(mock.bind).not.toHaveBeenCalled();
  expect(mock.discover).not.toHaveBeenCalled();
  expect(mock.save).not.toHaveBeenCalled();
});

it("stops the signed selection before OAuth when the shop belongs to another workspace", async () => {
  mock.host="https://brandhub.hommio.ai";
  vi.stubEnv("NODE_ENV","production");
  vi.stubEnv("SHOPIFY_PUBLIC_INSTALL_WORKSPACES","1");
  vi.stubEnv("SHOPIFY_PILOT_CLIENT_ID","public-app");
  vi.stubEnv("SHOPIFY_PILOT_CLIENT_SECRET",secret);
  vi.stubEnv("SHOPIFY_APP_INSTALL_URL","https://apps.shopify.com/hommio-test");
  const start=response();
  await handleShopifyOAuthStart(request("POST"),start.res);
  expect(start.data.status).toBe(200);
  const cookie=(start.data.headers.get("set-cookie") as string[])[0].split(";")[0];
  const domain=shop();
  mock.getShop.mockResolvedValue({customer_id:45,shop_domain:domain,status:'active'});
  const installed=response();
  await handleShopifyOAuthInstall(request("GET",cookie),installed.res,signed("/api/shopify/oauth/install",{shop:domain}));
  expect(installed.data.headers.get("location")).toContain("shopify_oauth=store_in_use");
  expect(mock.exchange).not.toHaveBeenCalled();
  expect(mock.bind).not.toHaveBeenCalled();
  expect(mock.discover).not.toHaveBeenCalled();
});
