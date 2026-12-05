import type { IncomingMessage, ServerResponse } from "node:http";
import { createClient } from "@supabase/supabase-js";
import { beforeEach, expect, it, vi } from "vitest";
import { handleRequest } from "../../src/index.js";

const upstream = vi.hoisted(() => vi.fn<typeof fetch>());
vi.mock("../../src/clients/supabase.client.js", async (original) => ({
  ...await original<typeof import("../../src/clients/supabase.client.js")>(),
  getSupabase: () => createClient("https://database.example.test", "test-key", { global: { fetch: upstream } }),
}));

async function get(path: string) {
  const req = { method: "GET", url: path, headers: { host: "localhost" } };
  const res = { writeHead: vi.fn(), setHeader: vi.fn(), end: vi.fn() };
  await handleRequest(req as IncomingMessage, res as unknown as ServerResponse);
  return { status: res.writeHead.mock.calls[0]?.[0], headers: res.setHeader.mock.calls,
    body: res.end.mock.calls[0]?.[0] };
}

beforeEach(() => upstream.mockReset());

it("reports readiness using a bounded read without returning brand data", async () => {
  upstream.mockResolvedValue(new Response(null, { status: 200 }));

  expect(await get("/ready")).toMatchObject({ status: 200, headers: [["Cache-Control", "no-store"]],
    body: JSON.stringify({ status: "ready" }) });
  expect(upstream).toHaveBeenCalledTimes(1);
  const [input, request] = upstream.mock.calls[0]!;
  const url = new URL(String(input));
  expect(url.pathname).toBe("/rest/v1/customer");
  expect(url.searchParams.get("select")).toBe("id");
  expect(url.searchParams.get("limit")).toBe("1");
  expect(request).toMatchObject({ method: "HEAD", signal: expect.any(AbortSignal) });
});

it("reports database failure while the process stays live, then detects recovery on the next probe", async () => {
  upstream.mockResolvedValueOnce(new Response(null, { status: 503 }));
  upstream.mockRejectedValueOnce(new Error("Private database connection detail"));
  upstream.mockResolvedValueOnce(new Response(null, { status: 200 }));

  for (let attempt = 0; attempt < 2; attempt++) {
    expect(await get("/ready")).toMatchObject({ status: 503, headers: [["Cache-Control", "no-store"]],
      body: JSON.stringify({ status: "unavailable" }) });
  }
  expect(await get("/health")).toMatchObject({ status: 200, body: JSON.stringify({ status: "ok" }) });
  expect(upstream).toHaveBeenCalledTimes(2);
  expect(await get("/ready")).toMatchObject({ status: 200, body: JSON.stringify({ status: "ready" }) });
  expect(upstream).toHaveBeenCalledTimes(3);
});
