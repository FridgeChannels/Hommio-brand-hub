import type { ServerResponse } from "node:http";
import { describe, expect, it, vi } from "vitest";
import { serveStatic } from "../../src/api/serve-static.js";
import { handleKlaviyoOAuthCallback } from "../../src/api/klaviyo-oauth.js";
import { handleShopifyOAuthCallback } from "../../src/api/shopify-oauth.js";

describe("one Brand Hub workspace", () => {
  it.each([
    ["/", "/brand/analytics"],
    ["/brand", "/brand/analytics"],
    ["/admin.html", "/brand/analytics"],
    ["/console", "/brand/analytics"],
    ["/hommio", "/brand/analytics"],
    ["/brand/dashboard?channel=amazon&days=7", "/brand/analytics?channel=amazon&days=7"],
    ["/orders-delivery", "/brand/orders"],
    ["/orders-delivery?order=QA-120&channel=dtc", "/brand/orders?order=QA-120&channel=dtc"],
    ["/campaign-editor?id=abc-12", "/brand/magnets/campaigns/abc-12"],
    ["/campaign-editor", "/brand/magnets/campaigns/new"],
    ["/brand-config?section=account", "/brand/settings/account"],
    ["/brand-config?shopify_oauth=invalid_state", "/brand/settings/integrations/shopify?shopify_oauth=invalid_state&channel=dtc"],
    ["/brand-config?section=klaviyo", "/brand/settings/integrations/klaviyo?channel=dtc"],
    ["/onboarding?step=brand", "/brand/settings/identity?setup=1"],
    ["/?section=onboarding&step=brand", "/brand/settings/identity?setup=1"],
    ["/brand-config?section=onboarding&step=klaviyo", "/brand/settings/integrations/klaviyo?setup=1&channel=dtc"],
    ["/discounts?channel=amazon", "/brand/resources/rewards?channel=amazon"],
    ["/batches?order=123", "/brand/magnets/batches?order=123"],
    ["/reorder/orders?view=batches", "/brand/magnets/batches?channel=amazon"],
    ["/reorder/orders/QA-120", "/brand/orders?order=QA-120&channel=amazon"],
    ["/reorder/discounts/11111111-2222-4333-8444-555555555555", "/brand/resources/rewards?detail=11111111-2222-4333-8444-555555555555&channel=amazon"],
    ["/reorder/discounts?channel=dtc", "/brand/resources/rewards?channel=amazon"],
    ["/reorder/settings/amazon", "/brand/settings/integrations/amazon?channel=amazon"],
  ])("opens the current workspace for %s", async (source, destination) => {
    const url = new URL(source, "http://localhost");
    // Fail before any old HTML is streamed.
    const res = { writeHead(code: number, headers: { Location?: string }) {
      expect(code).toBe(302);
      expect(headers.Location).toBe(destination);
    }, end: vi.fn() } as unknown as ServerResponse;
    expect(await serveStatic(url.pathname, res, url.searchParams)).toBe(true);
    expect(res.end).toHaveBeenCalledOnce();
  });

  it.each([["shopify", handleShopifyOAuthCallback], ["klaviyo", handleKlaviyoOAuthCallback]] as const)(
    "returns %s callback failures to the native DTC settings", async (provider, callback) => {
      const res = { writeHead: vi.fn(), end: vi.fn() };
      await callback(res as unknown as ServerResponse, new URL("http://localhost/callback"));
      const dest = new URL(res.writeHead.mock.calls[0][1].Location, "http://localhost");
      expect(dest.pathname).toBe("/brand/settings/integrations/" + provider);
      expect(dest.searchParams.get("channel")).toBe("dtc");
      expect(dest.searchParams.get(provider + "_oauth")).toBe("invalid_callback");
    });
});

describe("saved Amazon operation links", () => {
  it.each([
    ["/reorder/discounts/new?kind=amazon_coupon", "/brand/resources/rewards?create=coupon&channel=amazon"],
    ["/reorder/discounts/new?kind=amazon_promotion", "/brand/resources/rewards?create=promotion&channel=amazon"],
    ["/reorder/products/new", "/brand/resources/products?create=product&channel=amazon"],
    ["/reorder/products/11111111-2222-4333-8444-555555555555", "/brand/resources/products?sellerProduct=11111111-2222-4333-8444-555555555555&channel=amazon"],
  ])("restores the intended screen for %s", async (source, expected) => {
    const url = new URL(source, "http://localhost");
    const res = {writeHead: vi.fn(), end: vi.fn()};
    await serveStatic(url.pathname, res as unknown as ServerResponse, url.searchParams);
    expect(res.writeHead.mock.calls[0][1].Location).toBe(expected);
  });
  it("does not route retired Reorder scripts into the brand application", async () => {
    expect(await serveStatic("/reorder/assets/reorder.css", {} as ServerResponse)).toBe(false);
  });
  it.each(["/styles/styles.css", "/assets/screenshots/fc-dashboard-desktop.png"])(
    "excludes retired Admin presentation files at %s from the local service", async path => {
      const res = { writeHead: () => { throw new Error("Served retired Admin asset"); } };
      expect(await serveStatic(path, res as unknown as ServerResponse)).toBe(false);
    });
});

it.each([["shopify", handleShopifyOAuthCallback], ["klaviyo", handleKlaviyoOAuthCallback]] as const)(
  "keeps a declined %s authorization on its DTC page", async (provider, callback) => {
    const res = { writeHead: vi.fn(), end: vi.fn() };
    await callback(res as unknown as ServerResponse, new URL("http://localhost/callback?error=access_denied"));
    const dest = new URL(res.writeHead.mock.calls[0][1].Location, "http://localhost");
    expect(dest.pathname).toBe("/brand/settings/integrations/" + provider);
    expect(dest.searchParams.get(provider + "_oauth")).toBe("denied");
  });

it("uses the previous Amazon selection for the first read when a bookmark has no explicit channel", async () => {
  const {readFile} = await import("node:fs/promises");
  const {runInNewContext} = await import("node:vm");
  const prefetch = await readFile("docs/design/brand-hub-v1.1/first-resource-read.js", "utf8");
  const fetch = vi.fn().mockResolvedValue({});
  runInNewContext(prefetch, {
    window:{}, location:new URL("http://localhost/brand/resources/products"),
    URLSearchParams, fetch, localStorage:{getItem: (key: string) => key === "hommio-admin-channel" ? "amazon" : null},
  });
  expect(fetch.mock.calls[0][0]).toBe("/api/admin/products?view=catalog&channel=amazon");
});
