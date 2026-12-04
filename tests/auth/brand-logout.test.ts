import { ServerResponse, type IncomingMessage } from "node:http";
import { expect, it, vi } from "vitest";
import { handleAuthLogout } from "../../src/api/auth/handlers.js";

const signOut = vi.hoisted(() => vi.fn());
vi.mock("../../src/lib/supabase/server.js", () => ({
  createSupabaseServer: () => ({ auth: { signOut } }),
}));

it("reports a failed sign out and lets the operator retry", async () => {
  signOut.mockResolvedValue({ error: new Error("unavailable") });
  const req = { headers: {} } as IncomingMessage;
  const res = new ServerResponse(req);
  await handleAuthLogout(req, res);
  expect(res.statusCode).toBeGreaterThanOrEqual(500);
});

it("signs out the current browser session", async () => {
  signOut.mockResolvedValue({ error: null });
  const req = { headers: {} } as IncomingMessage;
  const res = new ServerResponse(req);
  await handleAuthLogout(req, res);
  expect(signOut).toHaveBeenCalledWith({ scope: "local" });
  expect(res.statusCode).toBe(200);
});
