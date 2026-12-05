import { ServerResponse, type IncomingMessage } from "node:http";
import { AuthRetryableFetchError } from "@supabase/supabase-js";
import { beforeEach, expect, it, vi } from "vitest";
import { handleAuthLogout } from "../../src/api/auth/handlers.js";

const signOut = vi.hoisted(() => vi.fn());
vi.mock("../../src/lib/supabase/server.js", () => ({
  createSupabaseServer: () => ({ auth: { signOut } }),
}));

beforeEach(() => {
  signOut.mockReset();
});

it("reports a failed sign out and lets the operator retry", async () => {
  signOut.mockResolvedValue({ error: new Error("unavailable") });
  const req = { headers: {} } as IncomingMessage;
  const res = new ServerResponse(req);
  await handleAuthLogout(req, res);
  expect(res.statusCode).toBeGreaterThanOrEqual(500);
  expect(signOut).toHaveBeenCalledTimes(1);
});

it("signs out the current browser session", async () => {
  signOut.mockResolvedValue({ error: null });
  const req = { headers: {} } as IncomingMessage;
  const res = new ServerResponse(req);
  await handleAuthLogout(req, res);
  expect(signOut).toHaveBeenCalledWith({ scope: "local" });
  expect(res.statusCode).toBe(200);
});

it("retries transient provider errors for the current browser session", async () => {
  const transient = new AuthRetryableFetchError("fetch failed", 0);
  signOut.mockResolvedValueOnce({ error: transient }).mockResolvedValueOnce({ error: transient }).mockResolvedValue({ error: null });
  const req = { headers: {} } as IncomingMessage;
  const res = new ServerResponse(req);

  await handleAuthLogout(req, res);

  expect(res.statusCode).toBe(200);
  expect(signOut.mock.calls).toEqual(Array.from({ length: 3 }, () => [{ scope: "local" }]));
});

it("returns an actionable error when transient sign-out attempts are exhausted", async () => {
  signOut.mockResolvedValue({ error: new AuthRetryableFetchError("fetch failed", 0) });
  const req = { headers: {} } as IncomingMessage;
  const res = new ServerResponse(req);
  const body = vi.spyOn(res, "end");

  await handleAuthLogout(req, res);

  expect(res.statusCode).toBe(503);
  expect(String(body.mock.calls[0]?.[0])).toContain("Could not sign out. Try again.");
  expect(signOut).toHaveBeenCalledTimes(3);
});
