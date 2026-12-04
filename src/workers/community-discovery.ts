import { pathToFileURL } from "node:url";
import { communitySocialUrl, discoveryCriteria, discoveryPosts, discoveryUuid } from "../hommio/community-discovery.js";

type Criteria = ReturnType<typeof discoveryCriteria>;
type Posts = ReturnType<typeof discoveryPosts>;
type Job = { id: string; lease: string; leaseUntil: string; criteria: unknown; prompt: string };
type Queue = {
  claim: () => Promise<Job | null>;
  finish: (job: Job, posts: Posts, failed: boolean) => Promise<unknown>;
};
type Search = (criteria: Criteria, prompt: string, deadline: number) => Promise<Posts>;

const domains: Record<Criteria["platforms"][number], string[]> = {
  Instagram: ["instagram.com"],
  TikTok: ["tiktok.com"],
  YouTube: ["youtube.com", "youtu.be"],
  X: ["x.com", "twitter.com"],
  Facebook: ["facebook.com"],
  Reddit: ["reddit.com"],
};

const responseFormat = {
  type: "json_schema",
  name: "community_platform_discovery",
  strict: true,
  schema: {
    type: "object",
    additionalProperties: false,
    required: ["outcome", "posts"],
    properties: {
      outcome: { type: "string", enum: ["searched", "unavailable"] },
      posts: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["url", "title", "body", "author", "postedAt", "hashtags"],
          properties: {
            url: { type: "string" },
            title: { type: ["string", "null"] },
            body: { type: "string" },
            author: { type: "string" },
            postedAt: { type: "string" },
            hashtags: { type: "array", items: { type: "string" } },
          },
        },
      },
    },
  },
};

type SearchItem = {
  type: string;
  status?: string;
  action?: { type: string; url?: string };
  content?: { type: string; text?: string }[];
};

function verifiedPosts(platform: Criteria["platforms"][number], body: unknown) {
  const response = body as { status?: string; output?: SearchItem[] } | null;
  if (response?.status !== "completed" || !Array.isArray(response.output)) throw new Error("response incomplete");
  const searches = response.output.filter(item => item.type === "web_search_call" && item.status === "completed");
  if (!searches.some(item => item.action?.type === "search")) throw new Error("no search completed");
  const answer = response.output.find(item => item.type === "message")?.content?.find(item => item.type === "output_text")?.text;
  const result = JSON.parse(answer ?? "null");
  if (result?.outcome !== "searched" || !Array.isArray(result.posts) || result.posts.length > 8) {
    throw new Error("platform unavailable or invalid search results");
  }

  const source = platform.toLowerCase();
  const opened = new Set(searches
    .filter(item => item.action?.type === "open_page")
    .map(item => communitySocialUrl(item.action?.url, source)));
  const posts = discoveryPosts(result.posts.map((post: object) => ({ ...post, platform, imageUrl: null, productId: null })));
  if (posts.some(post => !opened.has(post.source_url))) throw new Error("original post could not be verified");
  return posts;
}

export function createCommunityWebSearch(key: string, model: string, fetcher = fetch): Search {
  return async (criteria, prompt, deadline) => {
    const results = await Promise.allSettled(criteria.platforms.map(async platform => {
      const remaining = Math.min(120_000, deadline - Date.now() - 15_000);
      if (remaining <= 0) throw new Error("lease expiring");
      const response = await fetcher("https://api.openai.com/v1/responses", {
        method: "POST",
        headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" },
        signal: AbortSignal.timeout(remaining),
        body: JSON.stringify({
          model,
          reasoning: { effort: "low" },
          store: false,
          tools: [{ type: "web_search", filters: { allowed_domains: domains[platform] } }],
          tool_choice: "required",
          max_tool_calls: 16,
          max_output_tokens: 6000,
          instructions: `${prompt}
Process only the single platform in the input. Use the response schema for this connector and return at most 8 posts.
Open each original post and verify the actual creator handle, original timestamp (including time zone) and matching text there.
Use only directly visible source text for body (at most 20 words). Do not use brand-owned content, copied content or ads.
A search result, inaccessible original, repost, login screen or bare index is insufficient. If access restrictions prevent
completing the platform search, return outcome "unavailable" and no posts. Use "searched" with an empty list only if you
were able to search the platform and found no eligible content. Never infer dates from crawl time or copy text from snippets.`,
          input: JSON.stringify({ ...criteria, platforms: [platform] }),
          text: { format: responseFormat },
        }),
      });
      if (!response.ok) throw new Error("search API HTTP " + response.status);
      return verifiedPosts(platform, await response.json());
    }));

    // Do not log response bodies, source text, criteria, or API credentials.
    const failures = results.flatMap((result, index) => {
      if (result.status === "fulfilled") return [];
      const reason = result.reason;
      const safeDetail = reason instanceof Error && /^search API HTTP \d{3}$/.test(reason.message)
        ? reason.message : "search incomplete or source unverified";
      return [criteria.platforms[index] + " (" + safeDetail + ")"];
    });
    if (failures.length) throw new Error(failures.join(", "));
    return results.flatMap(result => result.status === "fulfilled" ? result.value : []);
  };
}

export async function runCommunityDiscovery(queue: Queue, search: Search) {
  const job = await queue.claim();
  if (!job) return;
  let posts: Posts = [];
  let failed = false;
  try {
    const criteria = discoveryCriteria(job.criteria);
    const deadline = Date.parse(job.leaseUntil);
    if (!criteria.platforms.length || !Number.isFinite(deadline)) throw new Error("invalid claim");
    posts = await search(criteria, job.prompt, deadline);
  } catch (error) {
    failed = true;
    console.warn(`Community Discovery ${job.id}: ${error instanceof Error ? error.message : "search failed"}`);
  }
  await queue.finish(job, posts, failed);
}

export function startCommunityDiscoveryWorker(queue: Queue, search: Search) {
  let stopped = false;
  let timer: NodeJS.Timeout | undefined;
  async function poll() {
    try {
      await runCommunityDiscovery(queue, search);
    } catch {
      console.warn("Community Discovery queue temporarily unavailable. Retrying.");
    } finally {
      if (!stopped) timer = setTimeout(poll, 15_000);
    }
  }
  void poll();
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
}

export function createCommunityDiscoveryQueue(origin: string, workerKey: string, fetcher = fetch): Queue {
  const hub = new URL(origin);
  const local = hub.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(hub.hostname);
  if ((!local && hub.protocol !== "https:") ||
      hub.username || hub.password || hub.pathname !== "/" || hub.search || hub.hash) {
    throw new Error("HOMMIO_COMMUNITY_HUB_URL must be an HTTPS origin or a local HTTP origin.");
  }
  const endpoint = new URL("/api/internal/community/discovery", hub).href;
  function request(body: object) {
    return fetcher(endpoint, {
      method: "POST",
      headers: { Authorization: "Bearer " + workerKey, "Content-Type": "application/json" },
      redirect: "error",
      signal: AbortSignal.timeout(10_000),
      body: JSON.stringify(body),
    });
  }

  return {
    async claim() {
      const response = await request({ action: "claim" });
      if (!response.ok) throw new Error("Community Discovery claim HTTP " + response.status);
      const data = await response.json() as { job?: Job | null };
      const job = data?.job;
      if (job === null) return null;
      if (!job || typeof job.id !== "string" || !discoveryUuid.test(job.id) ||
          typeof job.lease !== "string" || !discoveryUuid.test(job.lease) || typeof job.prompt !== "string") {
        throw new Error("Invalid Community Discovery claim.");
      }
      return job;
    },
    async finish(job, posts, failed) {
      const claim = { id: job.id, lease: job.lease };
      const response = await request(failed ? { action: "fail", ...claim } : {
        action: "complete", ...claim,
        posts: posts.map(post => ({
          platform: post.platform, url: post.source_url, title: post.title, body: post.body, author: post.author,
          postedAt: post.posted_at, hashtags: post.topics, imageUrl: post.image_url, productId: post.product_id,
        })),
      });
      if (response.status === 409) {
        console.info(`Community Discovery ${job.id}: claim is no longer active`);
        return;
      }
      if (!response.ok) throw new Error("Community Discovery result HTTP " + response.status);
      const result = await response.json() as { status?: string; insertedCount?: number };
      if (!["completed", "failed", "superseded"].some(status => result?.status === status)) {
        throw new Error("Invalid Community Discovery result.");
      }
      const count = Number.isSafeInteger(result.insertedCount) ? result.insertedCount : 0;
      console.info(`Community Discovery ${job.id}: ${result.status}, ${count} new posts`);
    },
  };
}

const usage = "Usage: npm run discovery:worker -- --once | --watch";

export async function runCommunityDiscoveryCommand(args: string[]) {
  const [mode] = args;
  if (args.length === 1 && mode === "--help") {
    console.log(usage);
    return;
  }
  if (args.length !== 1 || (mode !== "--once" && mode !== "--watch")) throw new Error(usage);
  const hub = process.env.HOMMIO_COMMUNITY_HUB_URL?.trim();
  const workerKey = process.env.HOMMIO_COMMUNITY_WORKER_TOKEN?.trim();
  const searchKey = process.env.OPENAI_API_KEY?.trim();
  if (!hub || !workerKey || !searchKey) {
    throw new Error("Set HOMMIO_COMMUNITY_HUB_URL, HOMMIO_COMMUNITY_WORKER_TOKEN, and OPENAI_API_KEY in the worker environment.");
  }
  const model = process.env.HOMMIO_COMMUNITY_SEARCH_MODEL?.trim() || "gpt-5-mini";
  const queue = createCommunityDiscoveryQueue(hub, workerKey);
  const search = createCommunityWebSearch(searchKey, model);
  if (mode === "--once") {
    await runCommunityDiscovery(queue, search);
    return;
  }
  const stop = startCommunityDiscoveryWorker(queue, search);
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runCommunityDiscoveryCommand(process.argv.slice(2)).catch(error => {
    console.error(error instanceof Error ? error.message : "Community Discovery worker could not run.");
    process.exitCode = 1;
  });
}
