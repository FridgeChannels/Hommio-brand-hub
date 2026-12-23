import type { IncomingMessage, ServerResponse } from "node:http";
import { Readable } from "node:stream";
import { afterEach, expect, it, vi } from "vitest";
import { handleKlaviyoOAuthCallback, handleKlaviyoOAuthInstall, handleKlaviyoOAuthStart } from "../../src/api/klaviyo-oauth.js";
import { AuthError } from "../../src/lib/auth/errors.js";

const { brand, requireCustomer, saveConfig, getConfig } = vi.hoisted(() => ({
  brand: vi.fn(), requireCustomer: vi.fn(), saveConfig: vi.fn(), getConfig: vi.fn(),
}));
vi.mock("../../src/config/env.js", () => ({ env: {
  nodeEnv: "development",
  shopifyAppHost: "https://brand.example",
  klaviyoClientId: "shared-app",
  klaviyoClientSecret: "unit-test-shared-secret",
  klaviyoOAuthRedirectUri: "https://brand.example/api/klaviyo/callback",
} }));
vi.mock("../../src/api/tenant-context.js", () => ({
  assertRequestCanWriteConfig: async () => {},
  getRequestCustomerId: brand,
  requireCurrentCustomer: requireCustomer,
}));
vi.mock("../../src/repositories/customer-klaviyo-config.repo.js", () => ({
  getKlaviyoConfigByCustomerId: getConfig,
  upsertKlaviyoConfig: saveConfig,
}));
vi.mock("../../src/klaviyo/segment-sync.js", () => ({ requestKlaviyoDirectorySync: vi.fn() }));
vi.mock("../../src/clients/klaviyo.client.js", () => ({ fetchKlaviyoAccountInfo: async () => ({ name: "QA" }) }));
vi.mock("../../src/clients/secrets.client.js", () => ({
  storeSecret: vi.fn(), deleteSecret: vi.fn(), klaviyoOauthTokenRef: () => "access",
  klaviyoOauthRefreshRef: () => "refresh",
}));
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

async function start(customerId: number) {
  brand.mockResolvedValue(customerId);
  const response = { writeHead: vi.fn(), end: vi.fn() };
  await handleKlaviyoOAuthStart(Readable.from([Buffer.from("{}")]) as IncomingMessage,
    response as unknown as ServerResponse);
  return { status: response.writeHead.mock.calls[0][0], body: JSON.parse(response.end.mock.calls[0][0]) };
}

it("uses the local callback only for the configured development brand", async () => {
  vi.stubEnv("NODE_ENV", "development");
  vi.stubEnv("KLAVIYO_LOCAL_BRAND_ID", "824");
  vi.stubEnv("KLAVIYO_LOCAL_CLIENT_ID", "local-test-app");
  vi.stubEnv("KLAVIYO_LOCAL_CLIENT_SECRET", "unit-test-only");
  const local = await start(824);
  expect(local.status).toBe(200);
  const params = new URL(local.body.authorizeUrl).searchParams;
  expect(params.get("client_id")).toBe("local-test-app");
  expect(params.get("redirect_uri")).toBe("http://127.0.0.1:4180/api/klaviyo/callback");
  for (const [id, mode] of [[825, "development"], [824, "production"]] as const) {
    vi.stubEnv("NODE_ENV", mode);
    const result = await start(id);
    expect(result.status).toBe(200);
    const shared = new URL(result.body.authorizeUrl).searchParams;
    expect(shared.get("client_id")).toBe("shared-app");
    expect(shared.get("redirect_uri")).toBe("https://brand.example/api/klaviyo/callback");
  }
});

it("stops a partially configured local brand before leaving Hommio", async () => {
  vi.stubEnv("NODE_ENV", "development");
  vi.stubEnv("KLAVIYO_LOCAL_BRAND_ID", "824");
  vi.stubEnv("KLAVIYO_LOCAL_CLIENT_SECRET", "");
  expect((await start(824)).status).toBe(400);
});

it("returns invited operators from login and starts a fresh multi-brand grant in their own workspace", async () => {
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("KLAVIYO_OAUTH_BRAND_ID", "826");
  vi.stubEnv("KLAVIYO_MULTI_BRAND_CLIENT_ID", "shared-invite-app");
  vi.stubEnv("KLAVIYO_MULTI_BRAND_CLIENT_SECRET", "fixture-invite-secret");
  async function install() {
    const response = { writeHead: vi.fn(), end: vi.fn() };
    await handleKlaviyoOAuthInstall({} as IncomingMessage, response as unknown as ServerResponse);
    return response.writeHead.mock.calls[0];
  }
  requireCustomer.mockRejectedValueOnce(new AuthError("Unauthorized"));
  const [loginStatus, loginHeaders] = await install();
  expect(loginStatus).toBe(302);
  expect(new URL(loginHeaders.Location, "https://brand.example").searchParams.get("next")).toBe("/api/klaviyo/oauth/install");

  requireCustomer.mockResolvedValue({ customer: { id: 827, status: 2 } });
  expect((await install())[0]).toBe(403);
  requireCustomer.mockResolvedValue({ customer: { id: 826, status: 1 } });
  const [privateStatus, privateHeaders] = await install();
  expect(privateStatus).toBe(302);
  const privateTarget = new URL(privateHeaders.Location);
  expect(privateTarget.searchParams.get("client_id")).toBe("shared-app");
  expect(privateTarget.searchParams.get("redirect_uri")).toBe("https://brand.example/api/klaviyo/callback");

  const sharedScopes = "accounts:read profiles:read segments:read campaigns:read templates:read profiles:write events:write events:read";
  expect(privateTarget.searchParams.get("scope")?.split(" ")).not.toContain("events:read");
  const states = [];
  for (const id of [827, 828]) {
    requireCustomer.mockResolvedValue({ customer: { id, status: 1 } });
    const [status, headers] = await install();
    expect(status).toBe(302);
    expect(headers["Cache-Control"]).toBe("no-store");
    const target = new URL(headers.Location);
    expect(target.origin + target.pathname).toBe("https://www.klaviyo.com/oauth/authorize");
    expect(target.searchParams.get("client_id")).toBe("shared-invite-app");
    expect(target.searchParams.get("redirect_uri")).toBe("https://brand.example/api/klaviyo/callback");
    expect(target.searchParams.get("scope")).toBe(sharedScopes);
    expect(new URL((await start(id)).body.authorizeUrl).searchParams.get("scope")).toBe(sharedScopes);
    expect(target.searchParams.get("code_challenge_method")).toBe("S256");
    states.push(target.searchParams.get("state"));
  }
  expect(states[0]).toMatch(/^[a-f0-9]{48}$/);
  expect(states[1]).not.toBe(states[0]);

  const exchange = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("Unexpected token exchange"));
  try {
    for (const state of [privateTarget.searchParams.get("state")!, states[0]!]) {
      const response = { writeHead: vi.fn(), end: vi.fn() };
      const callback = new URL("https://brand.example/api/klaviyo/callback");
      callback.searchParams.set("code", "fixture-code");
      callback.searchParams.set("state", state);
      await handleKlaviyoOAuthCallback(response as unknown as ServerResponse, callback, {} as IncomingMessage);
      expect(response.writeHead.mock.calls[0][1].Location).toContain("klaviyo_oauth=invalid_state");
    }
    expect(exchange).not.toHaveBeenCalled();
  } finally {
    exchange.mockRestore();
  }

  vi.stubEnv("KLAVIYO_MULTI_BRAND_CLIENT_SECRET", "");
  expect((await install())[0]).toBe(404);
});

it("requests profile and event writes only in the opted-in workspace at both entry points", async () => {
  vi.stubEnv("NODE_ENV", "development");
  vi.stubEnv("KLAVIYO_PROFILE_EVENT_WRITE_WORKSPACE_ID", "826");
  const readOnly = "accounts:read profiles:read segments:read campaigns:read templates:read";
  for (const id of [826, 827]) {
    const expected = id === 826 ? readOnly + " profiles:write events:write" : readOnly;
    expect(new URL((await start(id)).body.authorizeUrl).searchParams.get("scope")).toBe(expected);
    requireCustomer.mockResolvedValue({ customer: { id, status: 1 } });
    const response = { writeHead: vi.fn(), end: vi.fn() };
    await handleKlaviyoOAuthInstall({} as IncomingMessage, response as unknown as ServerResponse);
    expect(new URL(response.writeHead.mock.calls[0][1].Location).searchParams.get("scope")).toBe(expected);
  }
  vi.stubEnv("KLAVIYO_PROFILE_EVENT_WRITE_WORKSPACE_ID", "");
  expect(new URL((await start(826)).body.authorizeUrl).searchParams.get("scope")).toBe(readOnly);
});

it("records only confirmed write scopes after replacing an earlier grant", async () => {
  vi.stubEnv("NODE_ENV", "development");
  vi.stubEnv("KLAVIYO_PROFILE_EVENT_WRITE_WORKSPACE_ID", "826");
  const base = "accounts:read profiles:read segments:read";
  getConfig.mockResolvedValue({ scopes: base + " profiles:write events:write" });
  for (const scope of [undefined, base + " profiles:write", base + " profiles:write events:write"]) {
    const grant = new URL((await start(826)).body.authorizeUrl);
    const callback = new URL("https://brand.example/api/klaviyo/callback");
    callback.searchParams.set("state", grant.searchParams.get("state")!);
    callback.searchParams.set("code", "fixture-code");
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ access_token: "fixture", scope })));
    const response = { writeHead: vi.fn(), end: vi.fn() };
    await handleKlaviyoOAuthCallback(response as unknown as ServerResponse, callback, {} as IncomingMessage);
    expect(saveConfig).toHaveBeenLastCalledWith(expect.objectContaining({ customerId: 826, scopes: scope ?? base }));
    expect(response.writeHead.mock.calls[0][1].Location).toContain("klaviyo_oauth=success");
  }
});
