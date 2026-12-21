import { describe, expect, it, vi } from "vitest";
import {
  buildQuikrShortcuts,
  parseQuikrShortcut,
  readQuikrDocumentForSearch,
} from "../../src/api/card-quikr-shortcuts.js";

const guideRows = vi.hoisted(() => vi.fn());
vi.mock("../../src/clients/supabase.client.js", () => ({
  getSupabase: () => ({
    rpc: guideRows,
    from: () => {
      const empty = Promise.resolve({ data: [], error: null });
      const read = { select: () => read, eq: () => read, not: () => read, or: () => read,
        order: () => empty, then: empty.then.bind(empty) };
      return read;
    },
  }),
}));

describe("channel-specific Quikr shortcuts", () => {
  it("returns five defaults and uses only explicitly assigned published links", () => {
    const shortcuts = buildQuikrShortcuts([
      { shortcut: "products", title: "Find a bar", url: null },
      {
        shortcut: "tracking",
        title: "Track my order",
        url: "https://brand.example/track",
      },
      { shortcut: "support", title: "Help", url: "javascript:void(0)" },
      {
        shortcut: null,
        title: "An unrelated subscribe offer",
        url: "https://wrong.example",
      },
    ]);
    expect(shortcuts.map((item) => item.id)).toEqual([
      "products",
      "coupons",
      "subscription",
      "tracking",
      "support",
    ]);
    expect(shortcuts[0]).toEqual({
      id: "products",
      label: "Find a bar",
      url: null,
    });
    expect(shortcuts[2].url).toBeNull();
    expect(shortcuts[3].url).toBe("https://brand.example/track");
    expect(shortcuts[4].url).toBeNull();
    expect(buildQuikrShortcuts([])[0].label).toBe("Find a product");
  });

  it("accepts brand edits, permits clearing links and rejects unsafe destinations or extra keys", () => {
    expect(
      parseQuikrShortcut({
        id: "support",
        label: "Ask our team",
        url: " https://brand.example/help ",
      }),
    ).toEqual({
      shortcut: "support",
      purpose: "support",
      title: "Ask our team",
      url: "https://brand.example/help",
    });
    expect(
      parseQuikrShortcut({ id: "tracking", label: "Track", url: "" }).url,
    ).toBeNull();
    for (const input of [
      { id: "products", label: "Products", url: "https://other.example/cart" },
      { id: "coupons", label: "Coupons", url: "https://other.example/" },
      { id: "support", label: "Help", url: "javascript:alert(1)" },
      {
        id: "support",
        label: "Help",
        url: "https://name:secret@brand.example/",
      },
      { id: "unknown", label: "Help", url: "" },
      { id: "support", label: "", url: "" },
    ])
      expect(() => parseQuikrShortcut(input)).toThrow();
  });
});

it("publishes service search terms without storing a browser-only override", () => {
  expect(parseQuikrShortcut({
    id:"tracking", label:"Where’s my shipment?", url:"https://brand.example/track",
    keywords:[" Delivery lookup ", "delivery LOOKUP", "Parcel status"],
  })).toMatchObject({purpose:"Delivery lookup\nParcel status"});
});

it("requires a public sign-in page for fixed subscription destinations", () => {
  const shortcut = { id: "subscription", label: "Manage subscriptions" };
  expect(parseQuikrShortcut({ ...shortcut, url: "https://brand.example/account/login?lang=en#sign-in" }).url)
    .toBe("https://brand.example/account/login?lang=en#sign-in");
  expect(() => parseQuikrShortcut({ ...shortcut, url: "https://brand.example/account?token=placeholder" }))
    .toThrow(/public portal sign-in/);
});

it("protects personal portal URLs independently of the subscription provider", () => {
  const shortcut = { id: "subscription", label: "Manage subscriptions" };
  for (const path of [
    "/portal/0123456789abcdef/subscriptions",
    "/account/quick_actions/open?code=private",
    "/account/portal/login#code=private",
    "/account/login?brand_campaign_token=private",
  ]) {
    expect(() => parseQuikrShortcut({ ...shortcut, url: "https://brand.example" + path }))
      .toThrow(/public portal sign-in/);
  }
  const publicLink = "https://brand.example/rewards?code=SAVE";
  expect(parseQuikrShortcut({ ...shortcut, url: publicLink }).url).toBe(publicLink);
});

it("keeps private DTC portal destinations out of the published guide", async () => {
  guideRows.mockResolvedValue({ data: [
    { id: "shortcut:subscription", source: "link", title: "My subscription", details: [],
      url: "https://brand.example/account?token=placeholder" },
    { id: "link:sign-in", source: "link", title: "Portal sign-in", details: [],
      url: "https://brand.example/account?lang=en#sign-in" },
  ], error: null });
  const guide = await readQuikrDocumentForSearch(824, "dtc");
  expect(guide.entries[0]?.url).toBe("");
  expect(guide.body).not.toContain("placeholder");
  expect(guide.body).toContain("https://brand.example/account?lang=en#sign-in");
});
