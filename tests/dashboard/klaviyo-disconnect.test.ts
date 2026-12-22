import { beforeEach, afterEach, expect, it, vi } from "vitest";
import { disconnectKlaviyoAuthorization } from "../../src/services/brand-config.service.js";

const fixture = vi.hoisted(() => ({
  config: vi.fn(), rpc: vi.fn(), request: vi.fn(), secret: vi.fn(), present: vi.fn(),
}));
vi.mock("../../src/config/env.js", () => ({ env: {
  shopifyAppHost: "https://brand.example", secretsProvider: "supabase_vault",
} }));
vi.mock("../../src/repositories/customer-klaviyo-config.repo.js", async original => ({
  ...await original<typeof import("../../src/repositories/customer-klaviyo-config.repo.js")>(),
  getKlaviyoConfigByCustomerId: fixture.config,
}));
vi.mock("../../src/clients/supabase.client.js", () => ({ getSupabase: () => ({ rpc: fixture.rpc }) }));
vi.mock("../../src/clients/secrets.client.js", async original => ({
  ...await original<typeof import("../../src/clients/secrets.client.js")>(),
  hasSecret: fixture.present, resolveSecret: fixture.secret, deleteSecret: vi.fn(),
}));
const grant = { customer_id: 828, oauth_token_ref: "access-grant", oauth_refresh_ref: "refresh-grant" };
beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("KLAVIYO_MULTI_BRAND_CLIENT_ID", "shared-id");
  vi.stubEnv("KLAVIYO_MULTI_BRAND_CLIENT_SECRET", "shared-secret");
  vi.stubGlobal("fetch", fixture.request);
  fixture.config.mockResolvedValue(grant);
  fixture.present.mockResolvedValue(true);
  fixture.secret.mockResolvedValue("brand-refresh");
  fixture.request.mockResolvedValue(new Response(null, { status: 200 }));
  fixture.rpc.mockResolvedValue({ data: false, error: null });
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

it("revokes the ordinary brand installation with its shared app before conditional local cleanup", async () => {
  await expect(disconnectKlaviyoAuthorization(828)).rejects.toThrow(/changed/i);
  expect(fixture.secret).toHaveBeenCalledWith("refresh-grant");
  const [url, init] = fixture.request.mock.calls[0];
  expect(url).toBe("https://a.klaviyo.com/oauth/revoke");
  expect(init.method).toBe("POST");
  expect(new Headers(init.headers).get("authorization")).toBe("Basic " + Buffer.from("shared-id:shared-secret").toString("base64"));
  expect(init.body.get("token")).toBe("brand-refresh");
  expect(init.body.get("token_type_hint")).toBe("refresh_token");
  expect(fixture.rpc).toHaveBeenCalledWith("hommio_disconnect_klaviyo", {
    p_customer: 828, p_access_ref: "access-grant", p_refresh_ref: "refresh-grant",
  });
  expect(fixture.request.mock.invocationCallOrder[0]).toBeLessThan(fixture.rpc.mock.invocationCallOrder[0]);
});
it("keeps the grant available for retry after a rejected or interrupted revocation", async () => {
  for (const response of [401, 429, 503, 0]) {
    if (response) fixture.request.mockResolvedValueOnce(new Response("provider detail", {status:response}));
    else fixture.request.mockRejectedValueOnce(new Error("connection closed"));
    await expect(disconnectKlaviyoAuthorization(828)).rejects.toThrow(/try again/i);
  }
  expect(fixture.rpc).not.toHaveBeenCalled();
});
it("does not use a different grant's refresh token if the current grant has none", async () => {
  fixture.config.mockResolvedValue({...grant, oauth_refresh_ref:null});
  await expect(disconnectKlaviyoAuthorization(828)).rejects.toThrow(/refresh token/i);
  expect(fixture.request).not.toHaveBeenCalled();
  expect(fixture.rpc).not.toHaveBeenCalled();
});
it("can revoke an older deterministic grant when the stored refresh reference is null", async () => {
  fixture.config.mockResolvedValue({...grant, oauth_token_ref:"KLAVIYO_OAUTH_TOKEN_REF_828", oauth_refresh_ref:null});
  await expect(disconnectKlaviyoAuthorization(828)).rejects.toThrow(/changed/i);
  expect(fixture.secret).toHaveBeenCalledWith("KLAVIYO_OAUTH_REFRESH_REF_828");
  expect(fixture.request).toHaveBeenCalledTimes(1);
});
