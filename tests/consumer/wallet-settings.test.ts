import { describe, expect, it } from "vitest";
import { hommioWalletRecords } from "../../src/repositories/card-records.repo.js";
import type { CardContext } from "../../src/api/registered-card.js";

const card = { sn: "WALLET-CARD", customer_id: 824, brand: "Wallet brand", channel: "dtc" } as CardContext;
const snapshot = {
  points: 14,
  offers: [],
  assignments: [],
  shop: { shop_domain: "brand.myshopify.com", shopify_shop_id: "test-shop" },
};

describe("published brand appearance in the DTC wallet", () => {
  it("uses the website without requiring a linked shop, and uses the logo when the wordmark is absent", () => {
    const appearance = {
      logoUrl: "https://cdn.example.test/logo.png",
      websiteUrl: "https://shop.example.test/collections/offers",
    };
    expect(hommioWalletRecords(card, { ...snapshot, shop: null }, appearance)).toMatchObject({
      logoUrl: appearance.logoUrl,
      shopUrl: appearance.websiteUrl,
    });
  });

  it("leaves the generic coupon destination empty when no brand website is published", () => {
    expect(hommioWalletRecords(card, snapshot)).toMatchObject({
      logoUrl: null,
      shopUrl: null,
    });
  });

  it.each([
    "javascript:alert(1)",
    "http://example.test",
    "https://account:token@store.example.test",
    "/relative",
  ])("omits unsupported website destination %s", websiteUrl => {
    expect(hommioWalletRecords(card, snapshot, { websiteUrl }).shopUrl).toBeNull();
  });
});
