import { afterEach, expect, it, vi } from "vitest";
import { runBannerJobs } from "../src/services/banner-ai.js";

const m = vi.hoisted(() => ({ rpc: vi.fn(), from: vi.fn(), art: vi.fn(), catalog: vi.fn() }));
vi.mock("../src/clients/supabase.client.js", () => ({ getSupabase: () => m }));
vi.mock("../src/repositories/hommio-brand.repo.js", () => ({
  isUuid: () => true,
  listActiveCatalogProducts: m.catalog,
}));
vi.mock("../src/services/campaign-banner.service.js", () => ({
  generateProductCreative: m.art,
  prepareCampaignBanner: vi.fn(),
}));
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

function setup() {
  const events: string[] = [];
  const job = {
    id: "request",
    customer_id: 8,
    channel: "dtc",
    state: "waiting",
    version: "one",
    result: {},
    phase: "queued",
    step: 0,
    brief: {
      prepareAt: "2026-01-01",
      startsAt: "2031-01-01",
      validUntil: "2031-01-02",
      endsAt: "2031-01-03",
      goal: "Launch",
      products: [],
      audience: "",
    },
  };
  const updates: any[] = [];
  m.from.mockImplementation((table: string) => {
    let change: any;
    const query = {
      select: () => query,
      eq: () => query,
      lte: () => query,
      order: () => query,
      limit: () => ({ data: [structuredClone(job)] }),
      not: () => ({ data: [] }),
      update: (values: any) => {
        change = values;
        return query;
      },
      maybeSingle: () => {
        expect(table).toBe("hommio_banner_ai");
        if (change.sent_at) events.push("notification");
        Object.assign(job, change);
        updates.push(change);
        return { data: structuredClone(job) };
      },
    };
    return query;
  });
  m.catalog.mockResolvedValue([{ id: "p", title: "Berry" }]);
  m.rpc.mockImplementation((name, { p_action, p_id, p_customer, p_channel }) => {
    if (name !== "hommio_change_sn_campaign" || p_action !== "draft" || p_customer !== 8 || p_channel !== "dtc")
      throw Error("Unexpected operation");
    events.push(p_id ? "update" : "reserve");
    return { data: { id: "draft", revision: p_id ? 2 : 1, status: "draft" } };
  });
  vi.stubEnv("OPENROUTER_API_KEY", "fixture");
  vi.stubGlobal("fetch", async () => {
    events.push("model");
    return Response.json({
      choices: [
        {
          message: {
            content: JSON.stringify({
              name: "Winter",
              objective: "Discover berries",
              title: "Winter berry",
              detail: "A new flavor",
              cta: "Explore",
              product: "p",
              audience: "unresolved",
            }),
          },
        },
      ],
    });
  });
  m.art.mockRejectedValue(Error("missing image key"));
  return { events, job, updates };
}
it("reserves the same draft before model work, keeps partial content and notifies only after saving", async () => {
  const { events, job } = setup();
  await runBannerJobs();
  expect(events).toEqual(["reserve", "model", "update", "notification"]);
  expect(job).toMatchObject({ campaign_id: "draft", phase: "partial", state: "pending" });
  expect(m.rpc.mock.calls[1][1]).toMatchObject({
    p_id: "draft",
    p_revision: 1,
    p_data: { audienceGroups: [], banner: { productId: "p", imageUrl: "" } },
  });
});
it("never overwrites a newer revision or notifies when completion conflicts", async () => {
  const { events, job } = setup();
  m.rpc
    .mockResolvedValueOnce({ data: { id: "draft", revision: 1, status: "draft" } })
    .mockResolvedValueOnce({ error: { code: "55000" } });
  await runBannerJobs();
  expect(job.phase).toBe("failed");
  expect(events).not.toContain("notification");
});
it("expired opportunities never invoke a model or send notifications", async () => {
  const { events, job } = setup();
  job.brief.validUntil = "2022-01-01";
  await runBannerJobs();
  expect(job.state).toBe("expired");
  expect(events).toEqual([]);
});
it("a matching published opportunity suppresses the notification without broadening scope", async () => {
  const { job, events } = setup();
  const original = m.from.getMockImplementation()!;
  m.from.mockImplementation((table) => {
    if (table !== "hommio_campaign") return original(table);
    const q = original(table);
    return {
      ...q,
      select() {
        return this;
      },
      eq() {
        return this;
      },
      not: () => ({
        data: [
          {
            id: "current",
            status: "published",
            starts_at: job.brief.startsAt,
            ends_at: job.brief.endsAt,
            name: "Launch",
            sn_groups: [
              {
                id: "one",
                name: "Existing",
                filters: [],
                exclusions: [],
                cardScope: "all",
                experience: { productId: "p" },
              },
            ],
          },
        ],
      }),
    };
  });
  Object.assign(job.brief, { products: ["p"], audience: "all" });
  await runBannerJobs();
  expect(job.state).toBe("covered");
  expect(events).toEqual([]);
});
