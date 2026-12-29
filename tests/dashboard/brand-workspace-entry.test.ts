import { ServerResponse, type IncomingMessage } from "node:http";
import { describe, expect, it, vi } from "vitest";
import { getCurrentCustomer } from "../../src/lib/auth/getCurrentCustomer.js";
import { serveStatic } from "../../src/api/serve-static.js";
import * as supabase from "../../src/clients/supabase.client.js";
import { handleKlaviyoOAuthCallback } from "../../src/api/klaviyo-oauth.js";
import { handleShopifyOAuthCallback } from "../../src/api/shopify-oauth.js";

vi.mock("../../src/lib/auth/getCurrentCustomer.js", () => ({ getCurrentCustomer: vi.fn() }));
const request = { headers: {}, method: "GET" } as IncomingMessage;
const identity = { customer: { id: 42, product_line: "both" }, authUser: { id: "qa" } } as NonNullable<Awaited<ReturnType<typeof getCurrentCustomer>>>;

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

it("loads the recipe preview workspace when Settings Preview opens directly with a recipe ID", async () => {
  vi.mocked(getCurrentCustomer).mockResolvedValueOnce(identity);
  const res = response();
  await serveStatic("/brand/settings/preview", res, new URLSearchParams({
    mode: "recipe", id: "11111111-2222-4333-8444-555555555555",
  }), request);
  expect(res.statusCode).toBe(200);
  const html = String(vi.mocked(res.end).mock.calls[0][0]);
  expect(html).toContain('src="./engagement-preview.js"');
  expect(html).toContain('src="./consumer-preview.js"');
  expect(html).toContain("window.takeInitialRecipePreview");
  expect(html).not.toContain('id="preloaded-for-you"');
});

it("starts the saved Shopify candidates read from the authenticated direct import document", async () => {
  vi.mocked(getCurrentCustomer).mockResolvedValueOnce(identity);
  const res = response();
  const pathname = "/brand/resources/rewards/import/shopify";
  await serveStatic(pathname, res, new URLSearchParams(), request);
  expect(res.statusCode).toBe(200);
  const html = String(vi.mocked(res.end).mock.calls[0][0]);
  expect(html).toContain("'/brand/resources/rewards/import/shopify': '/api/admin/coupons/imports?view=live'");
  expect(html).toContain("window.takeInitialBrandRead");
});

it("reuses the authenticated Banner first read when opening Audience directly", async () => {
  const id = "11111111-2222-4333-8444-555555555555";
  const customer = { ...identity.customer, auth_user_id: identity.authUser.id };
  const campaigns = [{ id, name: "Saved Banner", audienceGroups: [{ name: "All", cardScope: "all" }] }];
  const rpc = vi.fn().mockResolvedValue({ data: { customer, campaigns }, error: null });
  const client = vi.spyOn(supabase, "getSupabase").mockReturnValue({ rpc } as never);
  try {
    vi.mocked(getCurrentCustomer).mockImplementationOnce(async (_req, _res, lookup) => {
      if (lookup) await lookup(identity.authUser.id);
      return identity;
    });
    const res = response();
    await serveStatic("/brand/magnets/campaigns/" + id, res, new URLSearchParams("step=audience"), request);
    expect(res.statusCode).toBe(200);
    expect(rpc).toHaveBeenCalledExactlyOnceWith("hommio_banner_editor_first_read", {
      p_auth_user: identity.authUser.id, p_channel: "dtc", p_id: id,
    });
    const html = String(vi.mocked(res.end).mock.calls[0][0]);
    const bootstrap = html.match(/<script id="initial-banner-detail" type="application\/json">(.*?)<\/script>/)?.[1];
    expect(JSON.parse(bootstrap ?? "null")).toEqual({ detailId: id, channel: "dtc", campaigns });
  } finally {
    client.mockRestore();
  }
});

it("strips invalid channel hints without replacing the preference", async () => {
  vi.mocked(getCurrentCustomer).mockResolvedValue(identity);
  const res = response();
  await serveStatic("/brand/orders", res, new URLSearchParams("channel=nope&order=20"), request);
  expect(res.getHeader("Location")).toBe("/brand/orders?order=20");
  expect(res.getHeader("Set-Cookie")).toBeUndefined();
});

describe("account sales channels", () => {
  it.each([
    { product_line: "dtc", cookie: "amazon", channels: ["dtc"], correction: "dtc" },
    { product_line: "asin_plus", cookie: "dtc", channels: ["amazon"], correction: "amazon" },
    { product_line: "asin_plus", cookie: undefined, channels: ["amazon"], correction: "amazon" },
    { product_line: "both", cookie: "amazon", channels: ["dtc", "amazon"], correction: undefined },
    { product_line: null, cookie: "amazon", channels: ["dtc"], correction: "dtc" },
  ] as const)("uses $product_line for an existing $cookie preference", async ({ product_line, cookie, channels, correction }) => {
    vi.mocked(getCurrentCustomer).mockResolvedValue({ ...identity, customer: { ...identity.customer, product_line } });
    const channelRequest = { ...request, headers: cookie ? { cookie: "hommio_channel=" + cookie } : {} } as IncomingMessage;
    const res = response();
    await serveStatic("/brand/settings/account", res, new URLSearchParams(), channelRequest);
    expect(res.statusCode).toBe(200);
    if (correction) expect(String(res.getHeader("Set-Cookie"))).toContain("hommio_channel=" + correction);
    else expect(res.getHeader("Set-Cookie")).toBeUndefined();
    const html = String(vi.mocked(res.end).mock.calls[0][0]);
    const account = JSON.parse(html.match(/<script id="brand-account" type="application\/json">(.*?)<\/script>/)?.[1] ?? "null");
    expect(account.channels).toEqual(channels);
  });

  it.each([
    ["dtc", "amazon", "/reorder/orders/QA-120", "dtc", "/brand/orders?order=QA-120"],
    ["asin_plus", "dtc", "/brand/orders?channel=dtc&order=QA-120", "amazon", "/brand/orders?order=QA-120"],
  ] as const)("redirects a %s account from an unavailable bookmark", async (product_line, cookie, source, correction, destination) => {
    vi.mocked(getCurrentCustomer).mockResolvedValue({ ...identity, customer: { ...identity.customer, product_line } });
    const url = new URL(source, "http://localhost");
    const channelRequest = { ...request, headers: { cookie: "hommio_channel=" + cookie } } as IncomingMessage;
    const res = response();
    await serveStatic(url.pathname, res, url.searchParams, channelRequest);
    expect(res.statusCode).toBe(302);
    expect(res.getHeader("Location")).toBe(destination);
    expect(String(res.getHeader("Set-Cookie"))).toContain("hommio_channel=" + correction);
  });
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

it("rejects an unavailable browser preference before the first product read", async () => {
  const {readFile} = await import("node:fs/promises");
  const {runInNewContext} = await import("node:vm");
  const context = await readFile("docs/design/brand-hub-v1.1/workspace-context.js", "utf8");
  const prefetch = await readFile("docs/design/brand-hub-v1.1/first-resource-read.js", "utf8");
  const fetch = vi.fn().mockResolvedValue({});
  const window = Object.assign(new EventTarget(), {fetch});
  const document = Object.assign(new EventTarget(), {
    cookie: "hommio_channel=dtc", baseURI: "http://localhost/brand-ui-assets/",
    getElementById: () => ({ textContent: JSON.stringify({ authUser: { id: "qa" }, channels: ["amazon"] }) }),
  });
  const browser = { window, document, history: {state:null}, location: new URL("http://localhost/brand/resources/products"), URL, URLSearchParams, fetch };
  runInNewContext(context, browser);
  runInNewContext(prefetch, browser);
  expect(fetch.mock.calls[0][0]).toBe("/api/admin/products?view=catalog&channel=amazon");
  expect(document.cookie).toMatch(/^hommio_channel=amazon;/);
});

it.each([
  { channels: ["dtc"], initial: "dtc" },
  { channels: ["amazon"], initial: "amazon" },
  { channels: ["dtc", "amazon"], initial: "amazon" },
])("renders and switches only the available sales channels $channels", async ({ channels, initial }) => {
  const { readFile } = await import("node:fs/promises");
  const { runInNewContext } = await import("node:vm");
  const [context, hub] = await Promise.all(["workspace-context.js", "hub.js"].map(file =>
    readFile(`docs/design/brand-hub-v1.1/${file}`, "utf8")));
  const topbar = { innerHTML: "" };
  const sidebar = Object.assign(new EventTarget(), { innerHTML: "", querySelector: () => ({ scrollTop: 0 }) });
  const content = { querySelector: () => null, querySelectorAll: () => [] };
  const overlay = new EventTarget();
  const elements = { topbar, sidebar, content, overlay, "brand-account": {
    textContent: JSON.stringify({ authUser: { id: "qa" }, channels }),
  } };
  const selector = { value: initial, getAttribute: (name: string) => name === "data-change" ? "shell-channel" : null };
  const document = Object.assign(new EventTarget(), {
    baseURI: "http://localhost/brand-ui-assets/", cookie: "hommio_channel=" + initial,
    body: { classList: { contains: () => false }, hasAttribute: () => false },
    getElementById: (id: keyof typeof elements) => elements[id],
    querySelector: (query: string) => query === '[data-change="shell-channel"]' ? selector : null,
    createElement: () => ({ setAttribute: () => {}, matches: () => false, remove: () => {} }),
  });
  const location = Object.assign(new URL("http://localhost/brand/settings/account"), { reload: vi.fn() });
  const fetch = vi.fn(async () => Response.json({ brand: null }));
  const window = Object.assign(new EventTarget(), { fetch });
  const browser = { document, window, location, history: { state: null, replaceState: vi.fn() }, URL, fetch, clearTimeout,
    matchMedia: () => Object.assign(new EventTarget(), { matches: false }) };
  runInNewContext(context, browser);

  function render() {
    runInNewContext(hub, browser);
    document.dispatchEvent(new Event("DOMContentLoaded"));
    const options = [...topbar.innerHTML.matchAll(/<option value="([a-z]+)"/g)].map(([, value]) => value);
    expect(options).toEqual(channels.length === 2 ? channels : []);
  }
  function choose(value: string) {
    selector.value = value;
    const event = new Event("change");
    Object.defineProperty(event, "target", { value: { closest: () => selector } });
    document.dispatchEvent(event);
  }

  render();
  expect(sidebar.innerHTML.includes('href="/brand/settings/for-you"')).toBe(initial === "dtc");
  if (initial === "amazon") {
    expect(sidebar.innerHTML).not.toMatch(/resources\/(rewards|recipes|points|membership)/);
    expect(sidebar.innerHTML).toContain('href="/brand/settings/amazon-for-you"');
    for (const path of ["rewards", "rewards/import/shopify", "recipes", "segments"]) {
      expect(runInNewContext('window.Hub.allowed("/brand/resources/' + path + '")', browser)).toBe(false);
    }
  }
  if (channels.length === 1) {
    expect(topbar.innerHTML).toContain(initial === "dtc" ? "<strong>DTC</strong>" : "<strong>Amazon</strong>");
    choose(initial === "dtc" ? "amazon" : "dtc");
    expect(location.reload).not.toHaveBeenCalled();
  } else {
    choose("dtc");
    expect(document.cookie).toMatch(/^hommio_channel=dtc;/);
    choose("amazon");
    expect(document.cookie).toMatch(/^hommio_channel=amazon;/);
    expect(location.reload).toHaveBeenCalledTimes(2);
  }
});

it.each(["/brand/resources/surveys", "/brand/setup-status"])("reuses the verified account and starts the first resource read for %s in the HTML response", async path => {
  vi.mocked(getCurrentCustomer).mockResolvedValue({
    customer: {id: 42, nickname: "QA <Brand>", status: 1}, authUser: {id: "qa", email: "brand@example.test"},
  } as typeof identity);
  const res = response();
  await serveStatic(path, res, new URLSearchParams(), request);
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

it('production workspace serves content-versioned static groups and keeps private HTML uncached',async()=>{
  vi.stubEnv('NODE_ENV','production');
  try {
    vi.mocked(getCurrentCustomer).mockResolvedValueOnce(identity);
    const res=response();
    await serveStatic('/brand/resources/points',res,new URLSearchParams(),request);
    const page=String(vi.mocked(res.end).mock.calls[0]?.[0]);
    expect(res.getHeader('Cache-Control')).toContain('no-store');
    const files=[...page.matchAll(/(?:href|src)="\.\/(workspace-[a-f0-9]+\.(?:js|css))"/g)].map(m=>m[1]!);
    expect(files).toHaveLength(3);
    expect(page.indexOf(files[0]!)).toBeGreaterThan(page.indexOf('id="brand-account"'));
    const moduleIndex=page.indexOf('src="./recipe-editor.js"');
    expect(moduleIndex).toBeGreaterThan(page.indexOf(files[1]!));
    expect(moduleIndex).toBeLessThan(page.indexOf(files[2]!));
    for(const file of files){
      const asset=response();
      expect(await serveStatic('/brand-ui-assets/'+file,asset)).toBe(true);
      expect(asset.getHeader('Cache-Control')).toContain('immutable');
      const body=String(vi.mocked(asset.end).mock.calls[0]?.[0]);
      expect(body.length).toBeGreaterThan(10000);
      expect(body.includes('id="brand-account"')).toBe(false);
      if(file.endsWith('.js'))expect(()=>new Function(body)).not.toThrow();
    }
    expect(await serveStatic('/brand-ui-assets/workspace-0000000000000000.js',response())).toBe(false);
  }finally{vi.unstubAllEnvs();}
});

it('starts same-channel reads for Toki and permitted Klaviyo settings without waiting for the UI',async()=>{
  const {readFile}=await import('node:fs/promises');
  const {runInNewContext}=await import('node:vm');
  const script=await readFile('docs/design/brand-hub-v1.1/first-resource-read.js','utf8');
  function early(pathname:string,canWriteConfig=true,channel='dtc'){
    const urls:string[]=[];
    const window={brandAccount:{access:{canWriteConfig}},brandChannel:{read:()=>channel}};
    runInNewContext(script,{window,location:{pathname,search:''},history:{},URLSearchParams,fetch:async(url:string)=>urls.push(url)});
    return urls;
  }
  expect(early('/brand/resources/points')).toEqual(['/api/admin/points?view=live&channel=dtc&scope=earning&visible=1','/api/admin/points?view=live&channel=dtc&scope=toki-activities']);
  expect(early('/brand/resources/points',true,'amazon')).toEqual([]);
  expect(early('/brand/settings/integrations/klaviyo')).toContain('/api/brand-config?view=brand-hub-integrations');
  expect(early('/brand/settings/integrations/klaviyo',false)).not.toContain('/api/brand-config?view=brand-hub-integrations');
});
