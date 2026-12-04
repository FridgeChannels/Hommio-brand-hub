import { afterEach, expect, it, vi } from "vitest";
import {
  createCommunityWebSearch, runCommunityDiscovery, startCommunityDiscoveryWorker,
  runCommunityDiscoveryCommand,
} from "../../src/workers/community-discovery.js";

const job = {
  id: "3fa5fd71-07a3-4879-b0a4-cc02c7b35334",
  lease: "035ae762-7a9d-4f53-8646-1a16bb9f03f4",
  leaseUntil: "2099-01-01T00:00:00.000Z",
  prompt: "Search public posts.",
  criteria: { platforms: ["Instagram"], keywords: ["Mosh"], hashtags: [], accounts: [] },
};
const post = {
  url: "https://www.instagram.com/reel/example1/?igsh=tracking",
  title: null,
  body: "Trying a MOSH protein bar.",
  author: "@creator",
  postedAt: "2026-11-09T20:13:00Z",
  hashtags: [],
};

function responses(body: object, visited = "", status = "completed") {
  return new Response(JSON.stringify({
    status,
    output: [
      { type: "web_search_call", status: "completed", action: { type: "search" } },
      ...(visited ? [{ type: "web_search_call", status: "completed", action: { type: "open_page", url: visited } }] : []),
      { type: "message", content: [{ type: "output_text", text: JSON.stringify(body) }] },
    ],
  }));
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

it("never starts without an explicit mode and a separately configured worker credential", async () => {
  vi.stubEnv("HOMMIO_COMMUNITY_HUB_URL", "https://hub.example.test");
  vi.stubEnv("HOMMIO_COMMUNITY_WORKER_TOKEN", "");
  vi.stubEnv("OPENAI_API_KEY", "test-key");
  await expect(runCommunityDiscoveryCommand([])).rejects.toThrow("Usage:");
  await expect(runCommunityDiscoveryCommand(["--watch"])).rejects.toThrow("HOMMIO_COMMUNITY_WORKER_TOKEN");
});

it("runs the saved rules against only the selected source, then submits the canonical original by lease", async () => {
  const fetcher = vi.fn<typeof fetch>().mockResolvedValue(
    responses({ outcome: "searched", posts: [post] }, "https://instagram.com/reel/example1/"),
  );
  const queue = { claim: vi.fn().mockResolvedValue(job), finish: vi.fn() };
  await runCommunityDiscovery(queue, createCommunityWebSearch("test-key", "gpt-5-mini", fetcher));
  const request = JSON.parse(String(fetcher.mock.calls[0][1]?.body));
  expect(request.tools[0].filters.allowed_domains).toEqual(["instagram.com"]);
  expect(request.store).toBe(false);
  expect(JSON.parse(request.input)).toEqual(job.criteria);
  expect(queue.finish).toHaveBeenCalledWith(job, [expect.objectContaining({
    platform: "Instagram", source_url: "https://www.instagram.com/reel/example1/", image_url: null, product_id: null,
  })], false);
});

it("reports a failed run when a selected platform cannot be verified, including after other platforms found results", async () => {
  const fetcher = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(responses({ outcome: "searched", posts: [post] }, post.url))
    .mockResolvedValueOnce(responses({ outcome: "unavailable", posts: [] }));
  const secondPlatform = { ...job, criteria: { ...job.criteria, platforms: ["Instagram", "TikTok"] } };
  const queue = { claim: vi.fn().mockResolvedValue(secondPlatform), finish: vi.fn() };
  const log = vi.spyOn(console, "warn").mockImplementation(() => {});
  try {
    await runCommunityDiscovery(queue, createCommunityWebSearch("test-key", "gpt-5-mini", fetcher));
    expect(queue.finish).toHaveBeenCalledExactlyOnceWith(secondPlatform, [], true);
    expect(log).toHaveBeenCalledWith(expect.stringContaining("TikTok"));
  } finally {
    log.mockRestore();
  }
});

it("rejects unvisited links and distinguishes them from a genuine empty search", async () => {
  const fetcher = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(responses({ outcome: "searched", posts: [post] }))
    .mockResolvedValueOnce(responses({ outcome: "searched", posts: [] }));
  const queue = { claim: vi.fn().mockResolvedValue(job), finish: vi.fn() };
  const log = vi.spyOn(console, "warn").mockImplementation(() => {});
  const search = createCommunityWebSearch("test-key", "gpt-5-mini", fetcher);
  try {
    await runCommunityDiscovery(queue, search);
    await runCommunityDiscovery(queue, search);
    expect(queue.finish.mock.calls).toEqual([[job, [], true], [job, [], false]]);
  } finally {
    log.mockRestore();
  }
});

it("waits while a run is active, then polls again and stops when asked", async () => {
  vi.useFakeTimers();
  let release: () => void = () => {};
  const firstSearch = new Promise<[]>(resolve => { release = () => resolve([]); });
  const queue = {
    claim: vi.fn().mockResolvedValueOnce(job).mockResolvedValue(null),
    finish: vi.fn(),
  };
  const search = vi.fn().mockReturnValue(firstSearch);
  const stop = startCommunityDiscoveryWorker(queue, search);
  await vi.advanceTimersByTimeAsync(45_000);
  expect(queue.claim).toHaveBeenCalledTimes(1);
  release();
  await vi.advanceTimersByTimeAsync(15_001);
  expect(queue.claim).toHaveBeenCalledTimes(2);
  stop();
  await vi.advanceTimersByTimeAsync(30_000);
  expect(queue.claim).toHaveBeenCalledTimes(2);
});
