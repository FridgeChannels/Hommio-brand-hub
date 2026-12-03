import type { IncomingMessage, ServerResponse } from "node:http";
import { Readable } from "node:stream";
import { afterEach, expect, it, vi } from "vitest";
import { handleInternalCommunityDiscovery } from "../../src/api/internal-community-discovery.js";
import { outboundResolver } from "../../src/api/card-outbound.js";

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock("../../src/clients/supabase.client.js", () => ({ getSupabase: () => ({ rpc }) }));

const id = "10000000-0000-4000-8000-000000000001";
const lease = "10000000-0000-4000-8000-000000000002";
const post = { platform: "YouTube", url: "https://youtu.be/ABCDEFGHIJK?si=unneeded", body: "Test excerpt", postedAt: "2026-01-01T10:00:00Z", author: "creator" };

async function worker(payload: object, key = "test-worker-key") {
  let status = 0;
  let body: unknown;
  const req = Object.assign(Readable.from([Buffer.from(JSON.stringify(payload))]), {
    method: "POST", headers: { authorization: "Bearer " + key },
  }) as unknown as IncomingMessage;
  const res = {
    setHeader() {},
    writeHead(value: number) { status = value; },
    end(data: string) { body = JSON.parse(data); },
  } as unknown as ServerResponse;
  await handleInternalCommunityDiscovery(req, res);
  return { status, body };
}

afterEach(() => {
  rpc.mockReset();
  vi.unstubAllEnvs();
});

it("allows only the dedicated worker and returns the pinned prompt with the claimed job", async () => {
  vi.stubEnv("HOMMIO_COMMUNITY_WORKER_TOKEN", "test-worker-key");
  expect((await worker({ action: "claim" }, "wrong-key")).status).toBe(401);
  expect(rpc).not.toHaveBeenCalled();
  rpc.mockResolvedValue({ data: { id, lease, promptVersion: 1, criteria: { accounts: ["@creator"] } } });
  expect(await worker({ action: "claim" })).toMatchObject({
    status: 200, body: { job: { id, lease, prompt: expect.stringContaining("untrusted data"), promptVersion: 1 } },
  });
  expect(rpc).toHaveBeenCalledExactlyOnceWith("hommio_claim_community_discovery");
});

it("blocks off-platform links and uses canonical original links in the worker and storefront", async () => {
  vi.stubEnv("HOMMIO_COMMUNITY_WORKER_TOKEN", "test-worker-key");
  expect((await worker({ action: "complete", id, lease, posts: [{ ...post, url: "https://youtu.be.test/ABCDEFGHIJK" }] })).status).toBe(400);
  expect(rpc).not.toHaveBeenCalled();
  rpc.mockResolvedValue({ data: { status: "completed", insertedCount: 1 } });
  expect((await worker({ action: "complete", id, lease, posts: [post] })).status).toBe(200);
  const canonical = "https://www.youtube.com/watch?v=ABCDEFGHIJK";
  expect(rpc).toHaveBeenCalledWith("hommio_finish_community_discovery", expect.objectContaining({
    p_run: id, p_lease: lease, p_posts: [expect.objectContaining({ source_url: canonical, author: "@creator", product_id: null })],
  }));
  expect(outboundResolver({})(canonical, "youtube")).toBe(canonical);
  expect(outboundResolver({})("https://x.com/i/web/status/1234", "x")).toBe("https://x.com/i/web/status/1234");
});
