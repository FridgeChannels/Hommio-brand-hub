import type { IncomingMessage, ServerResponse } from "node:http";
import { Readable } from "node:stream";
import { afterEach, expect, it, vi } from "vitest";
import { handleKlaviyoOAuthStart } from "../../src/api/klaviyo-oauth.js";

const { brand } = vi.hoisted(() => ({ brand: vi.fn() }));
vi.mock("../../src/config/env.js", () => ({ env: {
  nodeEnv: "development",
  klaviyoClientId: "shared-app",
  klaviyoClientSecret: "unit-test-shared-secret",
  klaviyoOAuthRedirectUri: "https://brand.example/api/klaviyo/callback",
} }));
vi.mock("../../src/api/tenant-context.js", () => ({
  assertRequestCanWriteConfig: async () => {},
  getRequestCustomerId: brand,
}));
vi.mock("../../src/repositories/customer-klaviyo-config.repo.js", () => ({
  getKlaviyoConfigByCustomerId: async () => null,
}));
afterEach(() => vi.unstubAllEnvs());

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
