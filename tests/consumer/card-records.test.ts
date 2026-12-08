import { describe, expect, it, vi } from "vitest";
import { assignedOffer, cardRecords } from "../../src/repositories/card-records.repo.js";

const database = vi.hoisted(() => vi.fn());
vi.mock("../../src/clients/supabase.client.js", () => ({ getSupabase: database }));

const row = {
  assignment_id: "assignment-a",
  campaign_id: "campaign-a",
  campaign: {
    name: "Welcome offer",
    status: "active",
    starts_at: null,
    ends_at: null,
  },
  ticket: {
    campaign_id: "campaign-a",
    status: "assigned",
    usage_mode: "unique",
    code: "WELCOME",
    expires_at: null,
  },
  redemptions: [],
};
const now = Date.parse("2026-12-02T00:00:00Z");
describe("coupons assigned to a magnet", () => {
  it("returns the usable issued code and excludes inconsistent campaign references", () => {
    expect(assignedOffer(row, now)[0]).toMatchObject({
      state: "ready",
      code: "WELCOME",
    });
    expect(
      assignedOffer(
        { ...row, ticket: { ...row.ticket, campaign_id: "other" } },
        now,
      ),
    ).toEqual([]);
  });
  it("handles a shared code's redemption per assignment and omits unavailable codes", () => {
    const shared = {
      ...row,
      ticket: { ...row.ticket, usage_mode: "shared", status: "available" },
    };
    expect(assignedOffer(shared, now)[0]?.state).toBe("ready");
    const redeemed = assignedOffer(
      { ...shared, redemptions: [{ assignment_id: row.assignment_id }] },
      now,
    )[0];
    expect(redeemed?.state).toBe("used");
    expect(redeemed).not.toHaveProperty("code");
    const expired = assignedOffer(
      {
        ...row,
        campaign: { ...row.campaign, ends_at: new Date(now).toISOString() },
      },
      now,
    )[0];
    expect(expired?.state).toBe("expired");
    expect(expired).not.toHaveProperty("code");
    const paused = assignedOffer(
      { ...row, campaign: { ...row.campaign, status: "paused" } },
      now,
    )[0];
    expect(paused?.state).toBe("unavailable");
    expect(paused).not.toHaveProperty("code");
  });
});

it("ties an issued Shopify discount to the verified shop instead of the wallet landing page", () => {
  const linked = {...row, campaign:{...row.campaign, shopify_discount_node_id:"gid://shopify/DiscountCodeNode/123"}};
  expect(assignedOffer(linked, now, "qa-shop.myshopify.com")[0]).toMatchObject({
    shopUrl: "https://qa-shop.myshopify.com/discount/WELCOME?redirect=%2Fcollections%2Fall",
  });
  expect(assignedOffer(linked, now, null)[0]).toMatchObject({shopUrl:null});
  expect(assignedOffer(row, now, "qa-shop.myshopify.com")[0]).not.toHaveProperty("shopUrl");
});

it("returns old assignments and no new Shopify offers after Toki binds", async () => {
  const linked = { ...row, campaign: { ...row.campaign, shopify_discount_node_id: "gid://shopify/DiscountCodeNode/123" } };
  const from = vi.fn((table: string) => {
    const query = {
      select: () => query, eq: () => query, order: () => query, limit: () => query, returns: () => query,
      maybeSingle: async () => ({ data: table === "customer_shopify_config" ?
        { shop_domain: "qa-shop.myshopify.com", shopify_shop_id: "123" } : null, error: null }),
      then: (done: (value: unknown) => void) => done({ data: table === "fc_coupon_assignment" ? [linked] : [], error: null }),
    };
    return query;
  });
  database.mockReturnValue({ from, rpc: async () => ({ data: null, error: null }) });
  const records = await cardRecords({ customer_id: 824, sn: "QA-CARD", channel: "dtc", brand: "QA", box_id: "box", toki: true });
  expect(records).toMatchObject({ toki: true, points: null, offers: [], coupons: [{ state: "ready", code: "WELCOME" }] });
});
