import { describe, expect, it } from "vitest";
import {
  parseWalletSettings,
  walletPresentation,
} from "../../src/repositories/wallet-settings.repo.js";

describe("brand wallet presentation", () => {
  it("uses a brand's published logo and Shop Now destination without a Shopify connection", () => {
    const settings = parseWalletSettings({
      logoUrl: " https://cdn.example.test/brand.png ",
      shopUrl: "https://store.example.test/collections/offers",
    });
    expect(walletPresentation(settings, null)).toEqual({
      logoUrl: "https://cdn.example.test/brand.png",
      shopUrl: "https://store.example.test/collections/offers",
    });
  });
  it("allows clearing either field, and only falls back to a verified Shopify domain", () => {
    const empty = parseWalletSettings({ logoUrl: "", shopUrl: null });
    expect(walletPresentation(empty, "brand.myshopify.com")).toEqual({
      logoUrl: null,
      shopUrl: "https://brand.myshopify.com",
    });
    expect(walletPresentation(empty, "brand.myshopify.com/attacker")).toEqual({
      logoUrl: null,
      shopUrl: null,
    });
  });
  it.each([
    "javascript:alert(1)",
    "http://example.test",
    "https://account:token@store.example.test",
    "/relative",
  ])("rejects %s on save", (url) => {
    expect(() =>
      parseWalletSettings({ logoUrl: url, shopUrl: null }),
    ).toThrow();
    expect(() =>
      parseWalletSettings({ logoUrl: null, shopUrl: url }),
    ).toThrow();
  });
});
