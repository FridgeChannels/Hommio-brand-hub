import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { createCommunityDiscoveryQueue, createCommunityWebSearch, runCommunityDiscovery } from "../../src/workers/community-discovery.js";

const workerUrl = "https://hub.example.test/api/internal/community/discovery";
const id = "3fa5fd71-07a3-4879-b0a4-cc02c7b35334";
const lease = "035ae762-7a9d-4f53-8646-1a16bb9f03f4";
const job = {
  id, lease, leaseUntil: "2099-01-01T00:00:00.000Z",
  prompt: "Prompt from the queue.",
  criteria: { platforms: ["YouTube"], keywords: ["Mosh"], hashtags: [], accounts: [] },
};

it("does not launch the collector when the Brand Hub web process starts", () => {
  const server = readFileSync(new URL("../../src/index.ts", import.meta.url), "utf8");
  expect(server).not.toMatch(/startConfiguredCommunityDiscoveryWorker|workers\/community-discovery/);
});

it("uses the worker interface and skips the AI when there is no queued work", async () => {
  const request = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json({ job: null }));
  const search = vi.fn();
  await runCommunityDiscovery(createCommunityDiscoveryQueue("https://hub.example.test/", "worker-key", request), search);
  expect(request).toHaveBeenCalledExactlyOnceWith(workerUrl, expect.objectContaining({
    method: "POST", headers: expect.objectContaining({ Authorization: "Bearer worker-key" }),
    redirect: "error", body: JSON.stringify({ action: "claim" }),
  }));
  expect(search).not.toHaveBeenCalled();
});

it("claims, sends the stored rules to AI, and writes verified results using the same lease", async () => {
  const post = {
    url: "https://youtu.be/ABCDEFGHIJK",
    title: null,
    body: "Tried a Mosh protein bar today.",
    author: "@creator",
    postedAt: "2026-11-09T15:13:00-05:00",
    hashtags: [],
  };
  const request = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ job }))
    .mockResolvedValueOnce(Response.json({
      status: "completed",
      output: [
        { type: "web_search_call", status: "completed", action: { type: "search" } },
        { type: "web_search_call", status: "completed", action: { type: "open_page", url: post.url } },
        { type: "message", content: [{ type: "output_text", text: JSON.stringify({ outcome: "searched", posts: [post] }) }] },
      ],
    }))
    .mockResolvedValueOnce(Response.json({ status: "completed", insertedCount: 1 }));
  const queue = createCommunityDiscoveryQueue("https://hub.example.test", "worker-key", request);
  await runCommunityDiscovery(queue, createCommunityWebSearch("search-key", "gpt-5-mini", request));
  expect(request.mock.calls.map(([url]) => url)).toEqual([workerUrl, "https://api.openai.com/v1/responses", workerUrl]);
  const ai = JSON.parse(String(request.mock.calls[1][1]?.body));
  expect(ai.instructions).toContain(job.prompt);
  expect(JSON.parse(ai.input)).toEqual(job.criteria);
  expect(request.mock.calls[1][1]?.headers).toMatchObject({ Authorization: "Bearer search-key" });
  expect(JSON.parse(String(request.mock.calls[2][1]?.body))).toMatchObject({
    action: "complete", id, lease,
    posts: [{
      ...post, postedAt: "2026-11-09T20:13:00.000Z", url: "https://www.youtube.com/watch?v=ABCDEFGHIJK",
      platform: "YouTube", imageUrl: null, productId: null,
    }],
  });
});

it("reports failure, and drops a stale lease without sending it again", async () => {
  const request = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ job }))
    .mockResolvedValueOnce(Response.json({ error: "lease" }, { status: 409 }));
  const search = vi.fn().mockRejectedValue(new Error("source unavailable"));
  await runCommunityDiscovery(createCommunityDiscoveryQueue("https://hub.example.test", "worker-key", request), search);
  expect(request).toHaveBeenCalledTimes(2);
  expect(JSON.parse(String(request.mock.calls[1][1]?.body))).toEqual({ action: "fail", id, lease });
});
