import { describe, expect, it } from "vitest";
import {
  buildQuikrShortcuts,
  parseQuikrShortcut,
} from "../../src/api/card-quikr-shortcuts.js";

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
