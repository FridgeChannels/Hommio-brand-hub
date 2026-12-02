import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const sql = readFileSync(
  "supabase/migrations/20261201240000_hommio_dashboard_facts.sql",
  "utf8",
);
const report = sql.slice(sql.indexOf("hommio_attribution_report"));

describe("dashboard fact storage", () => {
  it("stores a brand attribution total with no card", () => {
    expect(sql).toContain("create table if not exists public.hommio_attribution_report");
    expect(report).not.toMatch(/\bsn\b/);
    expect(sql).toContain("source in ('shopify', 'amazon_attribution')");
    expect(sql).toContain("unique (customer_id, channel, source, period_start, period_end)");
    expect(sql).toContain("attributed_revenue numeric(14, 2)");
  });

  it("keeps reported revenue separate from an estimated repurchase household", () => {
    expect(sql).toContain("basis in ('event', 'estimate', 'report')");
    expect(sql).toContain("where key in ('revenue_household', 'repurchase_rate')");
    expect(sql).toContain("where key in ('cumulative_revenue', 'verified_attributed_sales', 'revenue_report')");
    expect(sql).toContain("set basis = 'estimate'");
    expect(sql).toContain("set basis = 'report'");
  });
});
