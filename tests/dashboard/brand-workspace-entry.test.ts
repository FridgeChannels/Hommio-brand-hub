import { ServerResponse, type IncomingMessage } from "node:http";
import { describe, expect, it, vi } from "vitest";
import { getCurrentCustomer } from "../../src/lib/auth/getCurrentCustomer.js";
import { serveStatic } from "../../src/api/serve-static.js";
import { handleKlaviyoOAuthCallback } from "../../src/api/klaviyo-oauth.js";
import { handleShopifyOAuthCallback } from "../../src/api/shopify-oauth.js";

vi.mock("../../src/lib/auth/getCurrentCustomer.js", () => ({ getCurrentCustomer: vi.fn() }));
const request = { headers: {}, method: "GET" } as IncomingMessage;
const identity = { customer: { id: 42 } } as NonNullable<Awaited<ReturnType<typeof getCurrentCustomer>>>;

function response() {
  const res = new ServerResponse(request);
  const writeHead = res.writeHead.bind(res);
  res.writeHead = (code: number, headers: Record<string, string | string[]> = {}) => {
    for (const [key, value] of Object.entries(headers)) res.setHeader(key, value);
    return writeHead(code);
  };
  vi.spyOn(res, "end");
  return res;
}

it.each(["/", "/brand/settings/account", "/orders-delivery?order=QA-120", "/brand/resources/surveys/123"])(
  "requires a session before sending any workspace HTML for %s", async source => {
    vi.mocked(getCurrentCustomer).mockResolvedValue(null);
    const url = new URL(source, "http://localhost");
    const res = response();
    await serveStatic(url.pathname, res, url.searchParams, request);
    expect(res.statusCode).toBe(302);
    const login = new URL(String(res.getHeader("Location")), url);
    expect(login.pathname).toBe("/login");
    expect(login.searchParams.get("next")).toMatch(/^\/brand\//);
    if (source.includes("QA-120")) expect(login.searchParams.get("next")).toBe("/brand/orders?order=QA-120");
    expect(res.end).toHaveBeenCalledWith();
  });

it("returns no workspace if session verification fails", async () => {
  vi.mocked(getCurrentCustomer).mockRejectedValueOnce(new Error("service unavailable"));
  const res = response();
  await serveStatic("/brand/settings/account", res, new URLSearchParams(), request);
  expect(res.statusCode).toBe(503);
  expect(res.getHeader("Cache-Control")).toContain("no-store");
});

it("strips invalid channel hints without replacing the preference", async () => {
  vi.mocked(getCurrentCustomer).mockResolvedValue(identity);
  const res = response();
  await serveStatic("/brand/orders", res, new URLSearchParams("channel=nope&order=20"), request);
  expect(res.getHeader("Location")).toBe("/brand/orders?order=20");
  expect(res.getHeader("Set-Cookie")).toBeUndefined();
});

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
    ["/onboarding", "/brand/setup-status"],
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
    vi.mocked(getCurrentCustomer).mockResolvedValue(identity);
    const res = response();
    const expected = new URL(destination, url);
    const channel = expected.searchParams.get("channel");
    expected.searchParams.delete("channel");
    expect(await serveStatic(url.pathname, res, url.searchParams, request)).toBe(true);
    expect(res.statusCode).toBe(302);
    expect(res.getHeader("Location")).toBe(expected.pathname + expected.search);
    if (channel) expect(String(res.getHeader("Set-Cookie"))).toContain("hommio_channel=" + channel);
    expect(res.end).toHaveBeenCalledOnce();
  });

  it.each([["shopify", handleShopifyOAuthCallback], ["klaviyo", handleKlaviyoOAuthCallback]] as const)(
    "returns %s callback failures to the native DTC settings", async (provider, callback) => {
      const res = response();
      await callback(res as unknown as ServerResponse, new URL("http://localhost/callback"));
      const dest = new URL(String(res.getHeader("Location")), "http://localhost");
      expect(dest.pathname).toBe("/brand/settings/integrations/" + provider);
      expect(dest.searchParams.has("channel")).toBe(false);
      expect(String(res.getHeader("Set-Cookie"))).toContain("hommio_channel=dtc");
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
    vi.mocked(getCurrentCustomer).mockResolvedValue(identity);
    const res = response();
    await serveStatic(url.pathname, res, url.searchParams, request);
    expect(res.getHeader("Location")).toBe(expected.replace(/[?&]channel=amazon$/, ""));
    expect(String(res.getHeader("Set-Cookie"))).toContain("hommio_channel=amazon");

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
    const res = response();
    await callback(res as unknown as ServerResponse, new URL("http://localhost/callback?error=access_denied"));
    const dest = new URL(String(res.getHeader("Location")), "http://localhost");
    expect(dest.pathname).toBe("/brand/settings/integrations/" + provider);
    expect(dest.searchParams.get(provider + "_oauth")).toBe("denied");
  });

it("prefetches the same Amazon channel as the workspace Cookie", async () => {
  const {readFile} = await import("node:fs/promises");
  const {runInNewContext} = await import("node:vm");
  const context = await readFile("docs/design/brand-hub-v1.1/workspace-context.js", "utf8");
  const prefetch = await readFile("docs/design/brand-hub-v1.1/first-resource-read.js", "utf8");
  const fetch = vi.fn().mockResolvedValue({});
  const browser = {
    window:{}, location:new URL("http://localhost/brand/resources/products"),
    history:{state:null}, document:{cookie:"hommio_channel=amazon",baseURI:"http://localhost/"}, URL, URLSearchParams, fetch,
  };
  runInNewContext(context, browser);
  runInNewContext(prefetch, browser);
  expect(fetch.mock.calls[0][0]).toBe("/api/admin/products?view=catalog&channel=amazon");
});

it("reuses the verified account and starts its first resource read in the HTML response", async () => {
  vi.mocked(getCurrentCustomer).mockResolvedValue({
    customer: {id: 42, nickname: "QA <Brand>", status: 1}, authUser: {id: "qa", email: "brand@example.test"},
  } as typeof identity);
  const res = response();
  await serveStatic("/brand/resources/surveys", res, new URLSearchParams(), request);
  const html = String(vi.mocked(res.end).mock.calls[0][0]);
  expect(html).toContain('id="brand-account"');
  expect(html).toContain("brand@example.test");
  expect(html).not.toContain("QA <Brand>");
  expect(html).toContain("takeInitialBrandRead");
});

it("rechecks the document if another tab signs in to a different workspace", async () => {
  const {readFile} = await import("node:fs/promises");
  const {runInNewContext} = await import("node:vm");
  const script = await readFile("docs/design/brand-hub-v1.1/workspace-context.js","utf8");
  const bus = new EventTarget();
  const reload = vi.fn();
  const html = { hidden:false };
  runInNewContext(script, {
    BroadcastChannel: class { constructor() { return Object.assign(bus,{postMessage:vi.fn()}); } },
    window: Object.assign(new EventTarget(),{fetch:vi.fn()}),
    document:Object.assign(new EventTarget(), {
      documentElement:html, baseURI:"http://localhost/brand-ui-assets/",
      getElementById:()=>({textContent:JSON.stringify({authUser:{id:"brand-a"}})}),
    }),
    location:{protocol:"http:",reload}, URL, URLSearchParams,
  });
  const notify = (id:string) => bus.dispatchEvent(new MessageEvent("message",{data:{authUserId:id}}));
  notify("brand-a");
  expect(reload).not.toHaveBeenCalled();
  notify("brand-b");
  expect(html.hidden).toBe(true);
  expect(reload).toHaveBeenCalledOnce();
});
