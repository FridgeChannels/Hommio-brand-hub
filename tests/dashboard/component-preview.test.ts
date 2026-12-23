import type { IncomingMessage, ServerResponse } from "node:http";
import { Readable } from "node:stream";
import { beforeEach, expect, it, vi } from "vitest";
import { handleComponentPreview } from "../../src/api/component-preview.js";
import { renderGuide, type GuideEntry } from "../../src/hommio/quikr-guide.js";

const fixtures = vi.hoisted(() => ({
  rpc: vi.fn(),
  from: vi.fn(),
  menu: vi.fn(),
  guide: vi.fn(),
  outbound: vi.fn(),
  outboundPolicy: vi.fn(),
  catalog: vi.fn(),
  recipes: vi.fn(),
  scene: vi.fn(),
}));
vi.mock("../../src/clients/supabase.client.js", () => ({
  getSupabase: () => ({ from: fixtures.from, rpc: fixtures.rpc }),
}));
vi.mock("../../src/api/tenant-context.js", () => ({
  requireCurrentCustomer: (req: IncomingMessage) => ({
    customer: { id: Number(req.headers["x-owner"]), product_line: "both", nickname: "Account nickname" },
    authUser: { id: req.headers["x-actor"] },
  }),
}));
vi.mock("../../src/api/card-outbound.js", async importOriginal => ({
  ...await importOriginal<typeof import("../../src/api/card-outbound.js")>(),
  cardOutbound: fixtures.outbound,
  cardOutboundPolicy: fixtures.outboundPolicy,
}));
vi.mock("../../src/repositories/hommio-brand.repo.js", async importOriginal => ({
  ...await importOriginal<typeof import("../../src/repositories/hommio-brand.repo.js")>(),
  listActiveCatalogProducts: fixtures.catalog,
}));
vi.mock("../../src/api/card-quikr-shortcuts.js", () => ({
  getCardQuikrShortcuts: fixtures.menu,
  readQuikrDocumentForSearch: fixtures.guide,
  quikrDeliveryUrl: (url: unknown) => url,
}));
vi.mock("../../src/api/profile-preview.js", () => ({
  profileInput: (value: unknown) => value,
  readProfileScene: fixtures.scene,
}));
vi.mock("../../src/repositories/hommio-recipes.repo.js", () => ({ recipeLibrary: fixtures.recipes }));

async function request(body?: unknown, { path = "", owner = 6, actor = "brand-user", channel = "dtc" } = {}) {
  const req = Object.assign(Readable.from(body === undefined ? [] : [Buffer.from(JSON.stringify(body))]), {
    socket: { remoteAddress: "127.0.0.1" },
    method: body === undefined ? "GET" : "POST",
    headers: { "x-owner": String(owner), "x-actor": actor, "content-type": "application/json" },
  }) as unknown as IncomingMessage;
  let status: number | undefined;
  let data: any;
  const res = { setHeader: vi.fn(), writeHead: (next: number) => { status = next; },
    end: (value: string) => { data = JSON.parse(value); } } as unknown as ServerResponse;
  await handleComponentPreview(req, res, new URL("https://brand.invalid/api/admin/component-preview" + path + "?channel=" + channel));
  return { status, data };
}
beforeEach(() => {
  vi.resetAllMocks();
});

it("uses the configured name in component previews and a generic name when unset", async () => {
  fixtures.rpc.mockResolvedValueOnce({ data: { name: "Configured brand", primaryColor: "#123456" }, error: null });
  expect(await request(undefined, { path: "/appearance", owner: 17, channel: "amazon" })).toEqual({ status: 200,
    data: { appearance: { name: "Configured brand", primaryColor: "#123456" } } });
  fixtures.rpc.mockResolvedValueOnce({ data: null, error: null });
  expect(await request(undefined, { path: "/appearance", owner: 18 })).toEqual({ status: 200, data: { appearance: { name: "Brand" } } });
  expect(fixtures.rpc.mock.calls).toEqual([["hommio_brand_appearance", { p_customer: 17 }], ["hommio_brand_appearance", { p_customer: 18 }]]);
});

it("loads only the saved recipe from the authenticated brand and channel", async () => {
  const id = "ee111aa9-af2f-4b22-9654-88fc181f673e";
  fixtures.recipes.mockResolvedValueOnce([{
    id, title: "Saved recipe", enabled: false, imageUrl: "/media/recipes/cover.webp", ingredients: [],
    content: { internal: "editor data" }, servings: 2,
  }]).mockResolvedValueOnce([]);
  expect(await request({ id }, { path: "/recipe", channel: "amazon" })).toEqual({
    status: 200, data: { recipe: {
      id, title: "Saved recipe", enabled: true, imageUrl: "/media/recipes/cover.webp", ingredients: [], servings: 2,
    } },
  });
  expect(fixtures.recipes).toHaveBeenCalledExactlyOnceWith(6, "amazon", true);
  expect((await request({ id }, { path: "/recipe", owner: 7 })).status).toBe(404);
  expect((await request({ id, content: { title: "Unsaved edit" } }, { path: "/recipe" })).status).toBe(400);
  expect(fixtures.recipes).toHaveBeenCalledTimes(2);
});

it("uses the same Quikr model fallback configured for real card searches", async () => {
  const entry: GuideEntry = { id: "shortcut:tracking", title: "Track my order", source: "link",
    url: "https://shop.example/track", details: [] };
  fixtures.guide.mockResolvedValue({ body: renderGuide("dtc", [entry]), entries: [entry] });
  fixtures.outbound.mockResolvedValue((url: unknown) => url);
  fixtures.scene.mockResolvedValue({ published: { home: { products: [] }, placements: [] } });
  vi.stubEnv("OPENROUTER_API_KEY", "test-key");
  const send = vi.fn().mockResolvedValue({ ok: true, json: async () => ({
    choices: [{ message: { content: JSON.stringify({ intent: "tracking", query: "" }) } }],
  }) });
  vi.stubGlobal("fetch", send);
  try {
    expect(await request({ question: "dónde está mi paquete" }, { path: "/quikr" }))
      .toMatchObject({ status: 200, data: { found: true, result: { id: entry.id, url: entry.url } } });
    expect(send).toHaveBeenCalledTimes(1);
    expect(fixtures.from).not.toHaveBeenCalled();
  } finally {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  }
});

it("renders a product Banner preview from its channel catalog and validates the destination", async () => {
  const shop = "https://shop.example";
  const productId = "b2cd16ec-793e-4784-bc71-893c57ffe1e6";
  const url = shop + "/products/example?variant=2";
  const resolvedUrl = url + "&utm_source=hommio";
  const resolve = vi.fn((value: unknown) => value === url ? resolvedUrl : null);
  fixtures.outboundPolicy.mockResolvedValue({ resolve, shopOrigins: [shop] });
  fixtures.catalog.mockResolvedValueOnce([{
    id: productId, url, price: "12.00", quikr_source: shop + "/products/example", shopify_pack_size: 6,
  }]).mockResolvedValueOnce([]);
  const input = {
    title: "Product1", imageUrl: "https://static.example/banner.png", ctaLabel: "Shop now",
    destinationType: "product", productId, url: "https://other.example/unverified",
  };

  expect(await request(input, { path: "/banner" })).toMatchObject({
    status: 200, data: { banner: { ...input, url: resolvedUrl, detail: "$12.00", detailCaption: "Box of 6" } },
  });
  expect(fixtures.catalog).toHaveBeenCalledExactlyOnceWith(6, "dtc", [productId], true, true);
  expect(resolve).toHaveBeenCalledExactlyOnceWith(url);
  expect(await request(input, { path: "/banner", owner: 7 })).toMatchObject({
    status: 200, data: { banner: { url: null } },
  });
  expect(fixtures.catalog).toHaveBeenLastCalledWith(7, "dtc", [productId], true, true);
  expect(fixtures.from).not.toHaveBeenCalled();
});

it("rejects all requests to the former preview log endpoint without writing", async () => {
  const id = "5a62735a-e21f-4a39-9fd5-e7a49d3f91f3";
  for (const body of [
    { action: "start", module: "banner", subject: id },
    { action: "recording", session: id, enabled: true },
    { action: "event", session: id, eventId: id, name: "banner_destination" },
  ]) {
    expect((await request(body)).status).toBe(404);
  }
  expect(fixtures.from).not.toHaveBeenCalled();
});

it("uses the formal destination resolver for the saved Quikr shortcuts and channel-filtered search", async () => {
  const visiblePosts = { select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(),
    limit: vi.fn().mockResolvedValue({ data: [], error: null }) };
  fixtures.from.mockReturnValue(visiblePosts);
  fixtures.menu.mockResolvedValue([
    { id: "products", label: "Browse the catalog", url: null },
    { id: "coupons", label: "Find coupons", url: null },
    { id: "subscription", label: "My subscription", url: "https://shop.example/subscribe" },
    { id: "tracking", label: "Track my order", url: "https://unknown.example/track" },
  ]);
  fixtures.outbound.mockResolvedValue((url: unknown) =>
    typeof url === "string" && url.startsWith("https://shop.example/") ? url : null);
  expect(await request(undefined, { path: "/quikr", channel: "amazon" })).toMatchObject({
    status: 200, data: { communityAvailable: false, shortcuts: [
      { id: "products", label: "Browse the catalog", url: null },
      { id: "subscription", url: "https://shop.example/subscribe" }, { id: "tracking", url: null },
    ] },
  });
  fixtures.scene.mockResolvedValue({ published: {
    home: { products: [] }, placements: [],
  } });
  const entries: GuideEntry[] = [
    { id: "shortcut:subscription", title: "My subscription", source: "link", url: "https://shop.example/subscribe", details: [] },
    { id: "shortcut:tracking", title: "Track my order", source: "link", url: "https://unknown.example/track", details: [] },
  ];
  fixtures.guide.mockResolvedValue({ body: renderGuide("dtc", entries), entries });
  expect(await request({ question: "manage my subscription" }, { path: "/quikr" }))
    .toMatchObject({ status: 200, data: { found: true, result: { id: "shortcut:subscription" } } });
  expect(await request({ question: "track my order" }, { path: "/quikr" }))
    .toMatchObject({ status: 200, data: { found: false } });
  expect(fixtures.from).toHaveBeenCalledExactlyOnceWith("hommio_visible_community_post");
  expect(visiblePosts.eq.mock.calls).toEqual([["customer_id",6],["channel","amazon"]]);
  expect(visiblePosts.limit).toHaveBeenCalledExactlyOnceWith(1);
});

it("registers the default card for the authenticated brand and selected channel on local POST only", async () => {
  fixtures.rpc.mockResolvedValue({ data: "QTEST-LOCAL", error: null });
  expect((await request(undefined, { path: "/quikr-card" })).status).toBe(405);
  expect(await request({ owner: 88 }, {path: "/quikr-card", owner: 17, channel: "amazon"}))
    .toEqual({status: 200, data: {sn: "QTEST-LOCAL"}});
  expect(fixtures.rpc).toHaveBeenCalledExactlyOnceWith("hommio_default_quikr_card", {p_customer: 17, p_channel: "amazon"});
});

it("opens the authenticated brand's default Quikr card in production", async () => {
  vi.stubEnv("NODE_ENV", "production");
  try {
    fixtures.rpc.mockResolvedValue({data: "QTEST-PRODUCTION", error: null});
    expect(await request({}, {path: "/quikr-card"})).toMatchObject({status: 200, data: {sn: "QTEST-PRODUCTION"}});
  } finally { vi.unstubAllEnvs(); }
});
