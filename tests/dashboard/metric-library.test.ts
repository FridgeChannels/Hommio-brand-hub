import { describe, expect, it } from "vitest";
import {
  catalogFor,
  defaultLayout,
  layoutBoards,
  moveMetric,
  readingFor,
  toggleMetric,
} from "../../src/dashboard/lib/metric-library.js";

const REMOVED = [
  "interactive_households",
  "attributed_repeat_sales",
  "inserts_delivered",
  "repeat_orders",
  "total_taps",
  "activation_rate",
  "revenue_conversion",
  "repeat_order_value",
];

describe("Dashboard metric library", () => {
  it("uses the product metric boards and keeps rewards off Amazon", () => {
    const dtc = catalogFor("dtc").map((metric) => metric.key);
    const amazon = catalogFor("amazon").map((metric) => metric.key);
    expect(dtc).toEqual(expect.arrayContaining([
      "active_household",
      "revenue_household",
      "cumulative_revenue",
      "product_impressions",
      "recommendation_clicks",
      "dtc_jump",
      "product_ranking",
      "search_volume",
      "top_search_terms",
      "no_result_searches",
      "search_hit_rate",
      "search_jump_rate",
      "tool_usage",
      "survey_completion",
      "survey_results",
      "synced_posts",
      "related_product_clicks",
      "points_issued",
      "points_action_completion",
      "coupon_funnel",
      "verified_attributed_sales",
      "repurchase_rate",
      "revenue_report",
    ]));
    expect(amazon).not.toContain("points_issued");
    expect(amazon).not.toContain("points_action_completion");
    expect(amazon).not.toContain("coupon_funnel");
    expect(amazon).not.toContain("dtc_jump");
    expect(amazon).toContain("amazon_jump");
    for (const key of REMOVED) {
      expect(dtc).not.toContain(key);
      expect(amazon).not.toContain(key);
    }
  });

  it("starts with the three overview metrics and can hide or reorder them", () => {
    expect(defaultLayout("dtc")).toEqual([
      "active_household",
      "revenue_household",
      "cumulative_revenue",
    ]);
    const hidden = toggleMetric(defaultLayout("dtc"), "revenue_household");
    expect(hidden).not.toContain("revenue_household");
    const moved = moveMetric(defaultLayout("dtc"), "cumulative_revenue", "earlier");
    expect(moved[1]).toBe("cumulative_revenue");
    expect(moved[2]).toBe("revenue_household");
  });

  it("keeps each channel's layout separate", () => {
    const dtc = toggleMetric(defaultLayout("dtc"), "active_household");
    expect(defaultLayout("amazon")).toContain("active_household");
    expect(dtc).not.toContain("active_household");
  });

  it("keeps each board together and puts lists under that board's numbers", () => {
    const catalog = catalogFor("dtc");
    const layout = ["product_impressions", "product_ranking", "search_volume", "top_search_terms"];
    const boards = layoutBoards(layout, catalog);
    expect(boards.map((board) => board.board)).toEqual(["Conversion", "Quikr"]);
    expect(boards[0].numbers.map((metric) => metric.key)).toEqual(["product_impressions"]);
    expect(boards[0].panels.map((metric) => metric.key)).toEqual(["product_ranking"]);
    expect(boards[1].panels.map((metric) => metric.key)).toEqual(["top_search_terms"]);
  });

  it("reorders a metric only among metrics on the same board", () => {
    const layout = ["active_household", "product_impressions", "revenue_household"];
    const moved = moveMetric(layout, "revenue_household", "earlier", catalogFor("dtc"));
    expect(moved).toEqual(["revenue_household", "product_impressions", "active_household"]);
  });

  it("does not show purchase-backed metrics as zero when there are no purchase events", () => {
    const metric = catalogFor("dtc").find((item) => item.key === "cumulative_revenue");
    expect(readingFor(metric, false)).toEqual({ state: "no_purchase_data" });
    expect(readingFor(metric, false)).not.toEqual({ state: "value", value: 0 });
  });
});
