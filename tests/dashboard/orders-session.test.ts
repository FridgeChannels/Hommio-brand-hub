import type { IncomingMessage, ServerResponse } from "node:http";
import { expect, it, vi } from "vitest";
import { getCurrentCustomer } from "../../src/lib/auth/getCurrentCustomer.js";

const { auth } = vi.hoisted(() => ({
  auth: {
    getSession: vi.fn(),
    getClaims: vi.fn(),
  },
}));
vi.mock("../../src/lib/supabase/server.js", () => ({ createSupabaseServer: () => ({ auth }) }));

it("only starts the joined customer and order read for the verified session subject", async () => {
  auth.getSession.mockResolvedValue({ data: { session: { user: { id: "brand" }, access_token: "test", expires_at: Date.now()/1000 + 120 } } });
  const lookup = vi.fn().mockResolvedValue({ id: 3, auth_user_id: "brand" });
  const req = { headers: {} } as IncomingMessage;
  auth.getClaims.mockResolvedValueOnce({ data: null, error: new Error("invalid") });
  expect(await getCurrentCustomer(req, {} as ServerResponse, lookup)).toBeNull();
  expect(lookup).not.toHaveBeenCalled();
  auth.getClaims.mockResolvedValueOnce({ data: { claims: { sub: "other" } } });
  expect(await getCurrentCustomer(req, {} as ServerResponse, lookup)).toBeNull();
  expect(lookup).not.toHaveBeenCalled();
  auth.getClaims.mockResolvedValueOnce({ data: { claims: { sub: "brand" } } });
  expect((await getCurrentCustomer(req, {} as ServerResponse, lookup))?.customer.id).toBe(3);
});

it("can verify the first Orders request using public keys loaded at server startup", async () => {
  const keys = [{ kid: "test-signer", kty: "EC", alg: "ES256" }];
  vi.stubEnv("SUPABASE_URL", "https://test.supabase.co");
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ keys }, { headers: { "cache-control": "public, max-age=600" } })));
  try {
    const { primeSessionVerification } = await import("../../src/lib/auth/getCurrentCustomer.js");
    await primeSessionVerification();
    auth.getSession.mockResolvedValue({ data: { session: { user: { id: "brand" }, access_token: "test", expires_at: Date.now()/1000 + 120 } } });
    auth.getClaims.mockResolvedValueOnce({ data: { claims: { sub: "brand" } } });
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
