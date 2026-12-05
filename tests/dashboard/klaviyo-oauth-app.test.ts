import { afterEach, expect, it, vi } from "vitest";
import { getKlaviyoOAuthApp } from "../../src/klaviyo/oauth-app.js";

vi.mock("../../src/config/env.js", () => ({ env: {
  nodeEnv: "production",
  shopifyAppHost: "https://brandhub.hommio.ai",
  klaviyoClientId: "fixture-production",
  klaviyoClientSecret: "fixture-production-secret",
  klaviyoOAuthRedirectUri: "",
} }));

afterEach(() => vi.unstubAllEnvs());

it("exposes a restricted production OAuth client only to its configured workspace", () => {
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("KLAVIYO_OAUTH_BRAND_ID", "826");
  expect(getKlaviyoOAuthApp(826)).toMatchObject({ clientId: "fixture-production",
    redirectUri: "https://brandhub.hommio.ai/api/klaviyo/callback" });
  expect(getKlaviyoOAuthApp(827)).toBeNull();
});

it("preserves an unrestricted production client when no workspace is specified", () => {
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("KLAVIYO_OAUTH_BRAND_ID", "");
  expect(getKlaviyoOAuthApp(827)).toMatchObject({ clientId: "fixture-production" });
});

it("uses a separate shared production client for multiple brands without moving the private workspace", () => {
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("KLAVIYO_OAUTH_BRAND_ID", "826");
  vi.stubEnv("KLAVIYO_MULTI_BRAND_CLIENT_ID", "fixture-multi");
  vi.stubEnv("KLAVIYO_MULTI_BRAND_CLIENT_SECRET", "fixture-multi-secret");
  for (const customerId of [827, 828]) {
    expect(getKlaviyoOAuthApp(customerId)).toEqual({ clientId: "fixture-multi", clientSecret: "fixture-multi-secret",
      redirectUri: "https://brandhub.hommio.ai/api/klaviyo/callback" });
  }
  expect(getKlaviyoOAuthApp(826)).toMatchObject({ clientId: "fixture-production" });
  vi.stubEnv("KLAVIYO_MULTI_BRAND_CLIENT_SECRET", "");
  expect(getKlaviyoOAuthApp(827)).toBeNull();
});

it("preserves the local callback and client when running in development", () => {
  vi.stubEnv("NODE_ENV", "development");
  vi.stubEnv("KLAVIYO_OAUTH_BRAND_ID", "826");
  vi.stubEnv("KLAVIYO_LOCAL_BRAND_ID", "827");
  vi.stubEnv("KLAVIYO_LOCAL_CLIENT_ID", "fixture-local");
  vi.stubEnv("KLAVIYO_LOCAL_CLIENT_SECRET", "fixture-local-secret");
  expect(getKlaviyoOAuthApp(827)).toMatchObject({ clientId: "fixture-local",
    redirectUri: "http://127.0.0.1:4180/api/klaviyo/callback" });
});
