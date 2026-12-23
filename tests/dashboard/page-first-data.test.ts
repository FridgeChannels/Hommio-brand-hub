import { createClient } from "@supabase/supabase-js";
import { expect, it, vi } from "vitest";
import { loadDashboardFacts, loadQuikrJumpEvents } from "../../src/repositories/hommio-dashboard-facts.repo.js";

let requests: URL[] = [];
const db = createClient("http://localhost:54321", "test", { global: { fetch: async input => {
  const url = new URL(String(input));
  requests.push(url);
  const table = url.pathname.split("/").pop();
  const result = ["hommio_integration","customer_shopify_config","customer_klaviyo_config"].includes(table!) ? null : table === "hommio_survey" ? [{
    id: "s1", channel: "dtc", hommio_survey_question: [
      {id:"q1",prompt:"Flavor"}, {id:"q2",prompt:"Topics",question_type:"multiple_choice"},
      {id:"q3",prompt:"Feedback",question_type:"text_input"},
    ],
    hommio_survey_response: [
      {question_id:"q1",answer:"Lemon",created_at:"2026-12-01"},
      {question_id:"q2",answer:null,created_at:"2026-12-01"},
      {question_id:"q3",answer:"A private comment",created_at:"2026-12-01"},
    ],
  }] : [];
  return Response.json(result);
} } });
vi.mock("../../src/clients/supabase.client.js", () => ({ getSupabase: () => db }));

it("includes real survey results in analytics without another network round trip", async () => {
  requests = [];
  const facts = await loadDashboardFacts(17);
  expect(facts.surveyAnswers).toEqual([{channel:"dtc",prompt:"Flavor",answer:"Lemon",createdAt:"2026-12-01"}]);
  expect(requests.every(r => r.searchParams.get("customer_id") === "eq.17")).toBe(true);
});

it("starts only the selected page's data immediately and consumes that authorized response once", async () => {
  const { preloadDashboardPage, readDashboard } = await import("../../src/dashboard/lib/page-data.js");
  const network = vi.fn(async () => Response.json({ rows: ["saved"] }));
  vi.stubGlobal("fetch", network);
  try {
    preloadDashboardPage("campaign-editor", "amazon");
    expect(network.mock.calls).toHaveLength(2);
    const url = "/api/admin/campaigns/editor?channel=amazon";
    const response = await readDashboard(url);
    expect(await response.json()).toEqual({ rows: ["saved"] });
    expect(network).toHaveBeenCalledTimes(2);
    await readDashboard(url);
    await readDashboard("/api/admin/campaigns/editor?channel=dtc");
    expect(network).toHaveBeenCalledTimes(4);
  } finally { vi.unstubAllGlobals(); }
});

it("can open integrations without reading coupon campaigns or coupon settings", async () => {
  const { getIntegrationConfig } = await import("../../src/services/brand-config.service.js");
  requests = [];
  const view = await getIntegrationConfig(17);
  expect(view.customerId).toBe(17);
  expect(requests.some(r => r.pathname.includes("coupon"))).toBe(false);
});

it("starts the legacy segment page with its saved rows and integration status only", async () => {
  const { preloadDashboardPage, readDashboard } = await import("../../src/dashboard/lib/page-data.js");
  const network = vi.fn(async (_url: string) => Response.json({}));
  vi.stubGlobal("fetch", network);
  try {
    preloadDashboardPage("segment-config", "dtc");
    const urls = ["/api/segment-coupon-config?discountType=percentage", "/api/brand-config?view=integrations"];
    expect(network.mock.calls.map(([url]) => url)).toEqual(urls);
    for (const url of urls) await readDashboard(url);
    expect(network).toHaveBeenCalledTimes(2);
  } finally { vi.unstubAllGlobals(); }
});

it("shows a saved edit on the next read even when the opening request had already finished", async () => {
  const { preloadDashboardPage, readDashboard } = await import("../../src/dashboard/lib/page-data.js");
  let tag = "original";
  vi.stubGlobal("fetch", vi.fn(async (_url: string, options: RequestInit) => {
    if (options.method === "POST") tag = String(options.body);
    return Response.json({ tag });
  }));
  try {
    const resource = "/api/admin/tracking?channel=dtc";
    preloadDashboardPage("tracking", "dtc");
    await readDashboard(resource, { method: "POST", body: "saved" });
    expect(await (await readDashboard(resource)).json()).toEqual({ tag: "saved" });
  } finally { vi.unstubAllGlobals(); }
});

it("filters preview serials before the row limit on every card-level compatibility report", async () => {
  requests = [];
  const serials = new Set(['preview,1']);
  const condition = '(sn.is.null,sn.not.in.("preview,1"))';
  await loadDashboardFacts(17, serials);
  await loadQuikrJumpEvents(17, "2026-12-01", "2026-12-31", serials);
  const filtered = requests.filter(url => url.searchParams.get("or") === condition);
  expect(filtered.map(url => url.pathname.split("/").pop()).sort()).toEqual([
    "hommio_action_report", "hommio_event", "hommio_event", "hommio_point_ledger",
  ]);
  const survey = requests.find(url => url.pathname.endsWith("/hommio_survey"));
  expect(survey?.searchParams.get("hommio_survey_response.or")).toBe(condition);
});
