import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { beforeEach, describe, expect, it, vi } from "vitest";

const getSupabaseMock = vi.hoisted(() => vi.fn());

vi.mock("../../src/clients/supabase.client.js", () => ({
  getSupabase: getSupabaseMock,
}));

import {
  saveBrandActionRow,
  saveCampaignRow,
  saveCommunityState,
  saveSurveyRow,
  saveTokiConnection,
  upsertProductRows,
} from "../../src/repositories/hommio-brand.repo.js";

const UUID = "11111111-1111-4111-8111-111111111111";

function calls() {
  const seen: { table: string; method: string; payload: unknown }[] = [];
  const from = vi.fn((table: string) => {
    const builder: Record<string, unknown> = {};
    const terminal = async () => ({ data: { id: UUID }, error: null });
    for (const method of ["select", "eq", "in", "order", "delete", "neq"]) {
      builder[method] = vi.fn(() => builder);
    }
    builder.insert = vi.fn((payload: unknown) => {
      seen.push({ table, method: "insert", payload });
      return builder;
    });
    builder.upsert = vi.fn((payload: unknown) => {
      seen.push({ table, method: "upsert", payload });
      return builder;
    });
    builder.update = vi.fn((payload: unknown) => {
      seen.push({ table, method: "update", payload });
      return builder;
    });
    builder.single = terminal;
    builder.maybeSingle = async () => ({ data: null, error: null });
    builder.then = (resolve: (value: { data: unknown; error: null }) => unknown) => resolve({ data: [], error: null });
    return builder;
  });
  getSupabaseMock.mockReturnValue({ from });
  return seen;
}

describe("brand features write their tables", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("saves a campaign with its audience and content blocks", async () => {
    const rpc = vi.fn().mockResolvedValue({data:UUID,error:null});
    getSupabaseMock.mockReturnValue({rpc});
    const campaign = await saveCampaignRow(7, {
      id: "camp-1",
      channel: "dtc",
      name: "Spring",
      startsAt: "2026-12-01T00:00:00.000Z",
      endsAt: "2026-12-31T00:00:00.000Z",
      status: "published",
      audience: [{ kind: "dimension", dimensionKey: "city", value: "Austin" }],
      blocks: [{ block_type: "hero", payload: { title: "Hello" } }],
    });
    expect(rpc).toHaveBeenCalledExactlyOnceWith("hommio_save_campaign", {
      p_id: null,
      p_customer_id: 7,
      p_channel: "dtc",
      p_name: "Spring",
      p_starts_at: "2026-12-01T00:00:00.000Z",
      p_ends_at: "2026-12-31T00:00:00.000Z",
      p_priority: 3,
      p_audience: [{ kind: "dimension", dimensionKey: "city", value: "Austin" }],
      p_blocks: [{ block_type: "hero", payload: { title: "Hello" } }],
      p_draft: null,
    });
    expect(campaign.id).toBe(UUID);
  });

  it("saves survey configuration and questions as one operation", async () => {
    const from = vi.fn().mockImplementation(() => { throw new Error("Survey requires an atomic write"); });
    const rpc = vi.fn().mockResolvedValue({
      data: { id: UUID, questions: [{ id: UUID, prompt: "Fit?", required: true, options: ["Yes", "No"] }] },
      error: null,
    });
    getSupabaseMock.mockReturnValue({ from, rpc });
    const survey = await saveSurveyRow(7, {
      id: "survey-1",
      channel: "dtc",
      title: "Check-in",
      startsAt: "2026-12-01T00:00:00.000Z",
      endsAt: "2026-12-31T00:00:00.000Z",
      points: 10,
      maxPoints: 30,
      repeatDays: 14,
      audience: [],
      questions: [{ id: "q1", prompt: "Fit?", required: true, options: ["Yes", "No"] }],
    });
    expect(rpc).toHaveBeenCalledExactlyOnceWith("hommio_save_survey", expect.objectContaining({
      p_customer_id: 7,
      p_id: null,
      p_channel: "dtc",
      p_points: 10,
      p_repeat_days: 14,
      p_questions: [{ prompt: "Fit?", required: true, options: ["Yes", "No"] }],
    }));
    expect(survey.questions[0]?.id).toBe(UUID);
    expect(from).not.toHaveBeenCalled();
  });

  it("saves an action and its membership tier on the action tables", async () => {
    const seen = calls();
    await saveBrandActionRow(7, {
      key: "open_card",
      points: 5,
      maxPoints: 20,
      enabled: true,
      tiers: [{ tier: "Gold", points: 8, maxPoints: 40 }],
    });
    const action = seen.find((call) => call.table === "hommio_brand_action");
    const tier = seen.find((call) => call.table === "hommio_action_tier_reward");
    expect(JSON.stringify(action?.payload)).toContain("max_points");
    expect(JSON.stringify(action?.payload)).toContain("open_card");
    expect(JSON.stringify(tier?.payload)).toContain("Gold");
  });

  it("saves community settings without an email column", async () => {
    const seen = calls();
    await saveCommunityState(7, {
      enabled: true,
      settings: {
        dtc: { sync: true, mode: "custom", sources: ["instagram"], tags: ["strawberry"] },
        amazon: { sync: false, mode: "default", sources: [], tags: [] },
      },
    });
    const setting = seen.find((call) => call.table === "hommio_community_setting");
    const text = JSON.stringify(setting?.payload);
    expect(text).toContain("instagram");
    expect(text).not.toContain('"enabled"'); // A stale configuration must never re-enable Community.
    expect(text).not.toContain("email");
  });

  it("saves the product fields each channel is specified to keep", async () => {
    const seen = calls();
    await upsertProductRows(7, [
      {
        id: "p-strawberry",
        channel: "dtc",
        title: "Strawberry bar",
        tags: ["strawberry"],
        handle: "strawberry-bar",
        productType: "Bars",
        vendor: "Brand",
        status: "active",
        imageUrl: "https://cdn.example/strawberry-bar.jpg",
        price: "12.00",
        asin: null,
        brand: null,
        productTypes: [],
        classifications: [],
        url: "https://brand.example/products/strawberry-bar",
      },
    ]);
    const row = seen.find((call) => call.table === "hommio_product");
    const text = JSON.stringify(row?.payload);
    expect(text).toContain("handle");
    expect(text).toContain("image_url");
    expect(text).toContain("product_type");
    expect(text).toContain("strawberry-bar");
  });

  it("records Toki as ready and does not store the API key", async () => {
    const seen = calls();
    await saveTokiConnection(7, "ready");
    const row = seen.find((call) => call.table === "hommio_integration");
    const text = JSON.stringify(row?.payload);
    expect(text).toContain("toki");
    expect(text).toContain("ready");
    expect(text).not.toContain("secret-key");
  });

  it("saves the DTC brand box default through the fulfillment database function", async () => {
    const db = new PGlite();
    try {
      await db.exec(`
        create role anon;
        create role authenticated;
        create role service_role bypassrls;
        create table customer (id bigint primary key, product_line text, status smallint);
        create table hommio_brand_setting (customer_id bigint primary key, default_box_capacity integer);
        create table hommio_order_channel (customer_id bigint, order_id bigint, channel text);
        create table hommio_box (id uuid, customer_id bigint, order_id bigint, box_code text, capacity integer);
        create table hommio_card (customer_id bigint, box_id uuid);
        create function hommio_register_box(bigint, uuid, text, text[], boolean)
          returns boolean language sql as 'select true';
        grant select, update on customer to service_role;
        insert into customer values (7, 'dtc', 1);
      `);
      await db.exec(readFileSync(new URL("../../supabase/migrations/20261205055700_hommio_dtc_fulfillment_box_settings.sql", import.meta.url), "utf8"));
      const access = await db.query(`select has_function_privilege('authenticated',
        'public.hommio_set_dtc_default_box_capacity(bigint, integer)', 'execute') as can_execute`);
      expect(access.rows).toEqual([{ can_execute: false }]);
      await db.exec("set role service_role");
      const saved = await db.query("select hommio_set_dtc_default_box_capacity(7, 500) as capacity");
      expect(saved.rows).toEqual([{ capacity: 500 }]);
      const stored = await db.query("select default_box_capacity from hommio_brand_setting where customer_id = 7");
      expect(stored.rows).toEqual([{ default_box_capacity: 500 }]);
    } finally {
      await db.close();
    }
  }, 15_000);
});

describe("admin routes load and save those tables", () => {
  const source = (path: string) => readFileSync(path, "utf8");

  it("does not keep the brand pages on a process-wide workspace", () => {
    const files = [
      "src/api/admin-campaigns.ts",
      "src/api/admin-surveys.ts",
      "src/api/admin-points.ts",
      "src/api/admin-community.ts",
      "src/api/admin-products.ts",
      "src/api/admin-recipes.ts",
      "src/api/admin-tracking.ts",
      "src/api/admin-inserts.ts",
      "src/api/admin-connections.ts",
    ];
    for (const file of files) {
      expect(source(file), file).toContain("brand-store");
    }
    expect(source("src/api/membership-premises.ts")).toContain("hommio_integration");
  });
});
