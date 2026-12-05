import type { IncomingMessage, ServerResponse } from "node:http";
import { expect, it, vi } from "vitest";
import { forgetCurrentCustomer, getCurrentCustomer } from "../../src/lib/auth/getCurrentCustomer.js";
import { workspaceAccount } from "../../src/api/tenant-context.js";

const { auth } = vi.hoisted(() => ({
  auth: {
    getSession: vi.fn(),
    getClaims: vi.fn(),
  },
}));
vi.mock("../../src/lib/supabase/server.js", () => ({ createSupabaseServer: () => ({ auth }) }));

it("displays the verified account email and profile instead of the stored session profile", async () => {
  const expires = Math.floor(Date.now() / 1000) + 120;
  auth.getSession.mockResolvedValue({ data: { session: {
    user: { id: "brand", email: "old@example.test", user_metadata: { nickname: "Old name" } },
    access_token: "test", expires_at: expires,
  } } });
  auth.getClaims.mockResolvedValueOnce({ data: { claims: {
    sub: "brand", exp: expires, email: "confirmed@example.test", user_metadata: { nickname: "Current name" },
  } } });
  const lookup = vi.fn().mockResolvedValue({ id: 3, auth_user_id: "brand", status: 1 });
  const current = await getCurrentCustomer({ headers: {} } as IncomingMessage, {} as ServerResponse, lookup);
  expect(current?.authUser.user_metadata).toEqual({ nickname: "Current name" });
  expect(workspaceAccount(current!).authUser).toEqual({ id: "brand", email: "confirmed@example.test" });
});

it("stops serving a cached identity at the signed token expiry", async () => {
  vi.useFakeTimers();
  const req = { headers: { cookie: "fixture=short-lived" } } as IncomingMessage;
  try {
    const start = Math.floor(Date.now() / 1000) * 1000;
    vi.setSystemTime(start);
    auth.getSession.mockResolvedValue({ data: { session: {
      user: { id: "brand" }, access_token: "test", expires_at: start / 1000 + 120,
    } } });
    const lookup = vi.fn().mockResolvedValue({ id: 3, auth_user_id: "brand" });
    auth.getClaims.mockResolvedValueOnce({ data: { claims: { sub: "brand", exp: start / 1000 + 17 } } });
    expect(await getCurrentCustomer(req, {} as ServerResponse, lookup)).not.toBeNull();
    vi.setSystemTime(start + 16_000);
    expect(await getCurrentCustomer(req, {} as ServerResponse, lookup)).not.toBeNull();
    vi.setSystemTime(start + 17_000);
    auth.getClaims.mockResolvedValueOnce({ data: null, error: new Error("expired") });
    expect(await getCurrentCustomer(req, {} as ServerResponse, lookup)).toBeNull();
    expect(lookup).toHaveBeenCalledTimes(1);
  } finally {
    forgetCurrentCustomer(req);
    vi.useRealTimers();
  }
});

it("only starts the joined customer and order read for the verified session subject", async () => {
  const expires = Math.floor(Date.now() / 1000) + 120;
  auth.getSession.mockResolvedValue({ data: { session: { user: { id: "brand" }, access_token: "test", expires_at: expires } } });
  const lookup = vi.fn().mockResolvedValue({ id: 3, auth_user_id: "brand" });
  const req = { headers: {} } as IncomingMessage;
  auth.getClaims.mockResolvedValueOnce({ data: null, error: new Error("invalid") });
  expect(await getCurrentCustomer(req, {} as ServerResponse, lookup)).toBeNull();
  expect(lookup).not.toHaveBeenCalled();
  auth.getClaims.mockResolvedValueOnce({ data: { claims: { sub: "other", exp: expires } } });
  expect(await getCurrentCustomer(req, {} as ServerResponse, lookup)).toBeNull();
  expect(lookup).not.toHaveBeenCalled();
  auth.getClaims.mockResolvedValueOnce({ data: { claims: { sub: "brand", exp: expires } } });
  expect((await getCurrentCustomer(req, {} as ServerResponse, lookup))?.customer.id).toBe(3);
});

it("can verify the first Orders request using public keys loaded at server startup", async () => {
  const keys = [{ kid: "test-signer", kty: "EC", alg: "ES256" }];
  vi.stubEnv("SUPABASE_URL", "https://test.supabase.co");
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ keys }, { headers: { "cache-control": "public, max-age=600" } })));
  try {
    const { primeSessionVerification } = await import("../../src/lib/auth/getCurrentCustomer.js");
    await primeSessionVerification();
    const expires = Math.floor(Date.now() / 1000) + 120;
    auth.getSession.mockResolvedValue({ data: { session: { user: { id: "brand" }, access_token: "test", expires_at: expires } } });
    auth.getClaims.mockResolvedValueOnce({ data: { claims: { sub: "brand", exp: expires } } });
    const lookup = vi.fn().mockResolvedValue({ id: 3, auth_user_id: "brand" });
    await getCurrentCustomer({ headers: {} } as IncomingMessage, {} as ServerResponse, lookup);
    expect(auth.getClaims).toHaveBeenLastCalledWith("test", { jwks: { keys } });
  } finally {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  }
});

it("keeps the startup connection available for the first private database read", async () => {
  const request = vi.fn(async (_url: unknown, _init?: RequestInit & { dispatcher?: unknown }) =>
    Response.json({ keys: [] }));
  vi.stubEnv("SUPABASE_URL", "https://test.supabase.co");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "test-key");
  vi.stubGlobal("fetch", request);
  try {
    const { primeSessionVerification } = await import("../../src/lib/auth/getCurrentCustomer.js");
    const { getSupabase } = await import("../../src/clients/supabase.client.js");
    await primeSessionVerification();
    await getSupabase().from("order").select("id").eq("customer_id", 1);
    const transport = request.mock.calls[0]?.[1]?.dispatcher;
    expect(transport).toBeDefined();
    expect(request.mock.calls[1]?.[1]?.dispatcher).toBe(transport);
  } finally {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  }
});
