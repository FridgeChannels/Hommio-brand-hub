import type { IncomingMessage, ServerResponse } from "node:http";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { handleConsumerCards } from "../../src/api/consumer-cards.js";

const { rpc, cardContext, cardOutbound, supabaseFetch, from } = vi.hoisted(() => ({
  rpc: vi.fn(), cardContext: vi.fn(), cardOutbound: vi.fn(), supabaseFetch: vi.fn(), from: vi.fn(),
}));
vi.mock("../../src/clients/supabase.client.js", () => ({ getSupabase: () => ({ rpc, from }), supabaseFetch }));
vi.mock("../../src/api/registered-card.js", () => ({ cardContext }));
vi.mock("../../src/api/card-outbound.js", async importOriginal => ({
  ...await importOriginal<typeof import("../../src/api/card-outbound.js")>(), cardOutbound,
}));

const card = { sn: "QA-CARD", customer_id: 824, brand: "QA", channel: "dtc", toki: false };
const presentation = { appearance: { name: "Saved brand", primaryColor: "#4FE9EB" }, shopOrigins: ["https://shop.example"], dtcTag: "utm_source=card" };
const home = { brand: card.brand, channel: card.channel, banners: [{ title: "Fresh offer", imageUrl: "https://images.example/hero.webp" }], products: [] };
const heroWebp = "UklGRjIAAABXRUJQVlA4ICYAAACQAQCdASoCAAIAAUAmJQBOl0AAcwAA/vKpfxbFIbmfELvZAYAAAA==";

async function read(path = "", headers: IncomingMessage["headers"] = {}) {
  const res = { setHeader: vi.fn(), writeHead: vi.fn(), end: vi.fn() };
  await handleConsumerCards({ method: "GET", headers } as IncomingMessage, res as unknown as ServerResponse,
    new URL("https://consumer.example/api/consumer/cards/QA-CARD" + path));
  return { status: res.writeHead.mock.lastCall?.[0], data: JSON.parse(res.end.mock.lastCall![0]) };
}

beforeEach(() => {
  rpc.mockReset();
  cardContext.mockReset().mockResolvedValue(card);
  cardOutbound.mockReset();
  supabaseFetch.mockReset();
  const query = { select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(),
    maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
    then: (resolve: (value: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(resolve) };
  from.mockReset().mockReturnValue(query);
});
afterEach(() => vi.unstubAllEnvs());

it("reads the registered DTC card's current For You response in a single database request", async () => {
  rpc.mockResolvedValue({ data: { card, home: { ...home, campaignIds: ["matched"] }, presentation, hasReadyCoupon: true, communityAvailable: false }, error: null });

  expect(await read()).toMatchObject({
    status: 200,
    data: { sn: card.sn, brand: "Saved brand", hasReadyCoupon: true, communityAvailable: false, banners: [{ title: "Fresh offer", imageUrl: "https://images.example/hero.webp" }] },
  });
  expect(rpc).toHaveBeenCalledExactlyOnceWith("hommio_card_home_read", { p_sn: card.sn });
  expect(cardContext).not.toHaveBeenCalled();
  expect(from).not.toHaveBeenCalled();
});

it("uses the platform default on a registered card without any matching Campaign Banner", async () => {
  rpc.mockResolvedValue({ data: { card, home: { ...home, banners: [], campaignIds: [] }, presentation, heroWebp }, error: null });
  const result = await read("", { "x-hommio-hero": "inline" });
  expect(result).toMatchObject({ status: 200, data: { banners: [
    { title: "Saved brand", imageUrl: "/api/consumer/banner-media/default-banner.webp", url: null },
  ] } });
  expect(result.data).not.toHaveProperty("initialHeroImage");
});

it("only shows the current ranked Campaign Banners, with the default reserved for zero matches", async () => {
  const candidates = Array.from({ length: 6 }, (_, index) => ({
    title: "Campaign " + (index + 1), imageUrl: "https://images.example/ranked-" + index + ".webp",
  }));
  const defaultImage = "https://images.example/saved-default.webp";
  from().maybeSingle.mockResolvedValue({ data: { payload: { imageUrl: defaultImage } }, error: null });
  for (const count of [0, 1, 2, 3, 4, 5, 6, 2, 0]) {
    const banners = candidates.slice(0, count);
    rpc.mockResolvedValueOnce({ data: { card, home: { ...home, banners,
      campaignIds: banners.map(banner => banner.title) }, presentation }, error: null });
    const result = await read();
    expect(result.status).toBe(200);
    expect(result.data.banners.map((banner: { imageUrl: string }) => banner.imageUrl))
      .toEqual(count ? candidates.slice(0, Math.min(count, 5)).map(banner => banner.imageUrl) : [defaultImage]);
  }
});

it("skips Campaign Banners with unusable image URLs before filling the five positions", async () => {
  const banners = [...Array.from({ length: 5 }, () => ({ title: "Unavailable campaign", imageUrl: "" })), ...home.banners];
  const campaignIds = banners.map((_, index) => "campaign-" + index);
  const resultFor = (rows: typeof banners) => ({ data: { card, home: { ...home, banners: rows, campaignIds }, presentation, heroWebp }, error: null });
  rpc.mockResolvedValueOnce(resultFor(banners)).mockResolvedValueOnce(resultFor(banners.slice(0, 5)));
  const visible = await read("", { "x-hommio-hero": "inline" });
  expect(visible.data.banners).toMatchObject(home.banners);
  expect(visible.data).not.toHaveProperty("initialHeroImage");
  const fallback = await read();
  expect(fallback.data.banners).toMatchObject([{ imageUrl: "/api/consumer/banner-media/default-banner.webp" }]);
});

it("shows the saved brand default instead of the old channel banner on the next read", async () => {
  const imageUrl = "https://images.example/brand-default.webp";
  rpc.mockResolvedValue({ data: { card, home: { ...home, campaignIds: [] }, presentation, heroWebp }, error: null });
  const query = from();
  query.maybeSingle.mockResolvedValue({ data: { payload: { imageUrl, alt: "New artwork" } }, error: null });
  const result = await read("", { "x-hommio-hero": "inline" });
  expect(result).toMatchObject({ status: 200, data: { banners: [{ imageUrl, alt: "New artwork" }] } });
  expect(result.data).not.toHaveProperty("initialHeroImage");
  expect(query.eq).toHaveBeenCalledWith("customer_id", 824);
});

it("uses the Default Banner button label and the destination saved for the current card channel", async () => {
  const imageUrl = "https://images.example/brand-default.webp";
  rpc.mockResolvedValue({ data: { card, home: { ...home, campaignIds: [] }, presentation }, error: null });
  from().maybeSingle.mockResolvedValue({ data: { payload: { imageUrl, ctaLabel: "See what's new", destinations: {
    dtc: { destinationType: "activity", url: "https://shop.example/news" },
    amazon: null,
  } } }, error: null });
  expect((await read()).data.banners).toMatchObject([{
    imageUrl, ctaLabel: "See what's new", url: "https://shop.example/news?utm_source=card",
  }]);
});

it("displays a default product Banner's price and pack alongside formatted More prices", async () => {
  const productId = "11111111-1111-4111-8111-111111111111";
  const imageUrl = "https://images.example/brand-default.webp";
  const query = from();
  query.maybeSingle.mockResolvedValue({ data: { payload: { imageUrl, destinations: {
    dtc: { destinationType: "product", productId }, amazon: null,
  } } }, error: null });
  const row = { id: productId, price: "14.99", shopify_pack_size: null, quikr_details: ["Size: 6 Pack — 12 fl oz (355 mL) cans"],
    quikr_source: "https://shop.example/products/cherry", url: "https://shop.example/products/cherry" };
  const products = { select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), or: vi.fn().mockReturnThis(),
    in: vi.fn().mockReturnThis(), order: vi.fn().mockReturnThis(),
    range: vi.fn().mockResolvedValue({ data: [row], error: null }) };
  from.mockImplementation(table => table === "hommio_product" ? products : query);
  rpc.mockResolvedValue({ data: { card, home: { ...home, campaignIds: [], products: [
    { id: "blueberry", price: "21.99" }, { id: productId, price: "14.99", packSize: 6 },
    { id: "cad", price: "CA$24.00" }, { id: "unknown", price: null },
  ] }, presentation }, error: null });
  expect((await read()).data).toMatchObject({
    banners: [{ productId, detail: "$14.99", detailCaption: "Box of 6" }],
    products: [{ price: "$21.99" }, { price: "$14.99", packSize: 6 }, { price: "CA$24.00" }, { price: null }],
  });
});

it("batches product Campaigns outside More and retains unrelated activity details", async () => {
  const first = "11111111-1111-4111-8111-111111111111";
  const second = "22222222-2222-4222-8222-222222222222";
  const third = "33333333-3333-4333-8333-333333333333";
  const query = { select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), or: vi.fn().mockReturnThis(),
    in: vi.fn().mockReturnThis(), order: vi.fn().mockReturnThis(), range: vi.fn().mockResolvedValue({ data: [
      { id: first, price: "9.99", shopify_pack_size: 8, quikr_source: "https://shop.example/products/one" },
      { id: second, price: "7", shopify_pack_size: null, quikr_source: "https://shop.example/products/two",
        quikr_details: ["Size: 6 Pack, 12 Pack"] },
    ], error: null }) };
  from.mockReturnValue(query);
  const banners = [
    ...[first, second, third].map(productId => ({ ...home.banners[0], destinationType: "product", productId })),
    { ...home.banners[0], destinationType: "activity", detail: "Weekend offer" },
  ];
  rpc.mockResolvedValue({ data: { card, home: { ...home, banners, campaignIds: ["matched"],
    products: [{ id: third, price: "CA$35.00", packSize: 4 }] }, presentation }, error: null });
  expect((await read()).data.banners).toMatchObject([
    { detail: "$9.99", detailCaption: "Box of 8" }, { detail: "$7", detailCaption: null },
    { detail: "CA$35.00", detailCaption: "Box of 4" }, { detail: "Weekend offer", detailCaption: null },
  ]);
  expect(query.in).toHaveBeenCalledExactlyOnceWith("id", [first, second]);
  expect(query.eq).toHaveBeenCalledWith("customer_id", 824);
  expect(query.eq).toHaveBeenCalledWith("channel", "dtc");
});

it("includes the current full DTC mobile hero and keeps the published original on an opted-in read", async () => {
  rpc.mockResolvedValue({ data: { card, home, presentation, heroWebp }, error: null });

  expect(await read("", { "x-hommio-hero": "inline" })).toMatchObject({
    status: 200,
    data: {
      initialHeroImage: `data:image/webp;base64,${heroWebp}`,
      banners: [{ title: "Fresh offer", imageUrl: home.banners[0]!.imageUrl }],
    },
  });
  expect(rpc).toHaveBeenCalledExactlyOnceWith("hommio_card_home_with_hero", { p_sn: card.sn });
  expect(cardContext).not.toHaveBeenCalled();
  expect(supabaseFetch).not.toHaveBeenCalled();
});

it("uses the published original on older databases and on regular DTC home reads", async () => {
  rpc.mockResolvedValueOnce({ data: null, error: { code: "PGRST202" } })
    .mockResolvedValue({ data: { card, home, presentation, heroWebp }, error: null });

  const fallback = await read("", { "x-hommio-hero": "inline" });
  expect(fallback).toMatchObject({ status: 200, data: { banners: home.banners } });
  expect(fallback.data).not.toHaveProperty("initialHeroImage");
  expect(rpc.mock.calls).toEqual([
    ["hommio_card_home_with_hero", { p_sn: card.sn }],
    ["hommio_card_home_read", { p_sn: card.sn }],
  ]);

  rpc.mockClear();
  expect((await read()).data).not.toHaveProperty("initialHeroImage");
  expect(rpc).toHaveBeenCalledExactlyOnceWith("hommio_card_home_read", { p_sn: card.sn });
});

it("reads the DTC community feed and outbound configuration in one scoped request", async () => {
  rpc.mockResolvedValue({ error: null, data: { card, presentation, feed: { posts: [{
    id: 'post', title: 'QA published post', body: 'Post content', source: 'product_review', topics: [],
    saved: true, product_title: 'QA product', product_url: 'https://shop.example/products/item',
  }] } } });

  const result = await read("/community");
  expect(result).toMatchObject({ status: 200, data: {
    sn: card.sn, brand: "Saved brand", channel: "dtc", outboundPolicy: 1,
    communityAvailable: true,
    appearance: presentation.appearance,
    posts: [{ id: "post", title: "QA published post", saved: true, product: {
      title: "QA product", url: "https://shop.example/products/item?utm_source=card",
    } }],
  } });
  expect(result.data).not.toHaveProperty("presentation");
  expect(result.data).not.toHaveProperty("card");
  expect(rpc).toHaveBeenCalledExactlyOnceWith("hommio_card_community_read", { p_sn: card.sn });
  expect(cardContext).not.toHaveBeenCalled();
});

it("reads a Toki guest wallet without another database request for shop availability", async () => {
  rpc.mockResolvedValueOnce({ error: null, data: { card: { ...card, toki: true }, communityAvailable: true, tokiWallet: {
    assignments: [], points: null, offers: [], shop: null, outbound: presentation, tokiReady: true,
  } } });
  expect(await read("/records")).toMatchObject({ status: 200, data: {
    sn: card.sn, appearance: presentation.appearance, points: null, coupons: [], communityAvailable: true,
    loyalty: { provider: "toki", state: "guest" },
  } });
  expect(rpc).toHaveBeenCalledExactlyOnceWith("hommio_card_wallet_read", { p_sn: card.sn });
});

it.each([
  { label: "the registered brand", appearance: undefined, brand: card.brand, artwork: null, shopUrl: null },
  { label: "the saved brand name", appearance: {
    ...presentation.appearance, wordmarkUrl: "https://images.example/wordmark.png", logoUrl: "https://images.example/logo.png",
    websiteUrl: "https://shop.example/collections/all",
  }, brand: presentation.appearance.name, artwork: "https://images.example/wordmark.png", shopUrl: "https://shop.example/collections/all?utm_source=card" },
])("reads one Hommio wallet with $label and preserves all three coupon states", async ({ appearance, brand, artwork, shopUrl }) => {
  const assignment = {
    assignment_id: "assigned", campaign_id: "offer",
    campaign: { name: "Merchant discount", status: "active", shopify_discount_node_id: "gid://discount/1" },
    ticket: { campaign_id: "offer", code: "READY", status: "assigned", usage_mode: "unique" },
    redemptions: [],
  };
  rpc.mockResolvedValue({ data: { card, wallet: {
    points: 35, offers: [], logoUrl: "https://images.example/old-wallet.png", shopUrl: "https://shop.example/old-wallet",
    shop: { shop_domain: "qa-shop.myshopify.com", shopify_shop_id: "1" },
    outbound: { ...presentation, appearance, shopOrigins: [...presentation.shopOrigins, "https://qa-shop.myshopify.com"] },
    assignments: [assignment, { ...assignment, assignment_id: "used", redemptions: [{ assignment_id: "used" }] },
      { ...assignment, assignment_id: "blocked", campaign: { ...assignment.campaign, status: "paused" } }],
  } }, error: null });

  const result = await read("/records");
  expect(result).toMatchObject({ status: 200, data: {
    sn: card.sn, brand, points: 35, logoUrl: artwork, shopUrl,
    coupons: [
      { id: "assigned", state: "ready", code: "READY", shopUrl: "https://qa-shop.myshopify.com/discount/READY?redirect=%2Fcollections%2Fall&utm_source=card" },
      { id: "used", state: "used" },
      { id: "blocked", state: "unavailable" },
    ],
  } });
  expect(result.data.coupons[1]).not.toHaveProperty("code");
  expect(result.data.coupons[2]).not.toHaveProperty("code");
  expect(rpc).toHaveBeenCalledExactlyOnceWith("hommio_card_wallet_read", { p_sn: card.sn });
  expect(cardContext).not.toHaveBeenCalled();
  expect(cardOutbound).not.toHaveBeenCalled();
});

it("scopes Quikr coupon restrictions to this card's wallet and visible products, without codes", async () => {
  const id = "11111111-1111-4111-8111-111111111111";
  const gid = "gid://shopify/Product/11";
  const assignment = {
    assignment_id: "issued", campaign_id: "a", campaign: { name: "Discount", status: "active", shopify_discount_node_id: "d" },
    ticket: { campaign_id: "a", code: "ISSUED-SECRET", status: "assigned", usage_mode: "unique" }, redemptions: [],
  };
  const wallet = { points: 35, shop: null, outbound: presentation, assignments: [assignment],
    offers: ["x", "y", "z"].map(key => ({ id: key, title: "Promo", threshold: 50, available: key !== "z" })) };
  rpc.mockImplementation(async name => ({ data: name === "hommio_card_wallet_read"
    ? { card, wallet } : { ...home, products: [{ id }] } }));
  const rules = [
    { coupon: { id: "owned", campaign_id: "a" }, rule: { discountTarget: "order", codes: ["PREVIEW-SECRET"] } },
    { coupon: { id: "x", campaign_id: "b" }, rule: { discountTarget: "product", productGids: [gid, "gid://shopify/Product/22"], minPurchaseQuantity: 2 } },
    { coupon: { id: "y", campaign_id: "c" }, rule: { discountTarget: "product", productGids: [] } },
    { coupon: { id: "z", campaign_id: "d" }, rule: { discountTarget: "order" } },
  ];
  const eq = vi.fn().mockReturnThis();
  const selected = vi.fn().mockReturnThis();
  from.mockImplementation(table => ({ eq, select: vi.fn().mockReturnThis(), in: selected,
    data: table === "hommio_product" ? [{ id, external_id: gid }, { id: "private", external_id: "gid://shopify/Product/22" }] : rules }));
  const result = await read("/records?view=quikr");
  expect(result.status).toBe(200);
  expect(result.data.coupons[0].restrictions).toEqual({ discountTarget: "order" });
  expect(result.data.offers[0].restrictions).toEqual({ discountTarget: "product", productIds: [id], minPurchaseQuantity: 2 });
  expect(result.data.offers[1].restrictions).toBeUndefined();
  expect(result.data.offers[2].restrictions).toBeUndefined();
  expect(JSON.stringify(result)).not.toMatch(/SECRET|gid:\/\/shopify/);
  expect(eq).toHaveBeenCalledWith("customer_id", card.customer_id);
  expect(eq).toHaveBeenCalledWith("channel", "dtc");
  expect(selected).toHaveBeenCalledWith("id", [id]);
  rpc.mockImplementation(async name => ({ data: name === "hommio_card_wallet_read" ? { card, wallet }
    : name === "hommio_card_target_context" ? { ...card, tier_targeted: false, needs: {} }
    : { ...home, products: [{ id }] } }));
  from.mockImplementation(table => ({ eq, select: vi.fn().mockReturnThis(), in: selected,
    data: table === "hommio_product" ? [{ id: "pineapple", title: "Pineapple", external_id: "gid://shopify/Product/22",
      tags: ["concept", "not-for-sale"], quikr_details: ["Concept product, internal review"] }] : rules }));
  const catalogResult = await read("/records?view=quikr");
  expect(catalogResult.data.offers[0].restrictions?.productIds).toContain("pineapple");
  from.mockImplementation(() => { throw Error("Unavailable"); });
  const fallback = await read("/records?view=quikr");
  expect(fallback.status).toBe(200);
  expect(fallback.data.offers[0].restrictions).toBeUndefined();
  expect(fallback.data.coupons[0].code).toBeUndefined();
  expect((await read("/records")).data.coupons[0].code).toBe("ISSUED-SECRET");
  rpc.mockResolvedValueOnce({ data: { card: { ...card, toki: true }, tokiWallet: { ...wallet, tokiReady: true } } });
  expect((await read("/records?view=quikr")).data).toMatchObject({ coupons: [], offers: [], loyalty: { state: "guest" } });
});

it("returns the published website for generic coupons when no Shopify or attribution settings are present", async () => {
  const websiteUrl = "https://brand.example/offers";
  rpc.mockResolvedValue({ data: { card, wallet: {
    points: 12, offers: [], shop: null, assignments: [],
    outbound: { appearance: { websiteUrl, logoUrl: "https://brand.example/logo.png" } },
  } }, error: null });

  expect(await read("/records")).toMatchObject({
    status: 200, data: { shopUrl: websiteUrl, logoUrl: "https://brand.example/logo.png" },
  });
  expect(rpc).toHaveBeenCalledOnce();
});

it.each(["", "/records"])("does not fall back for an unregistered card on %s", async path => {
  rpc.mockResolvedValue({ data: null, error: null });
  expect(await read(path)).toMatchObject({ status: 404 });
  expect(rpc).toHaveBeenCalledOnce();
  expect(cardContext).not.toHaveBeenCalled();
});

it("serves the current DTC first Banner from the configured public media bucket on the consumer origin", async () => {
  vi.stubEnv("SUPABASE_URL", "https://hommio-test.example");
  const source = "https://hommio-test.example/storage/v1/object/public/product-images/qa/banner.webp";
  const image = Uint8Array.from([1, 2, 3]);
  supabaseFetch.mockResolvedValue(new Response(image, { headers: { "Content-Type": "image/webp" } }));
  rpc.mockResolvedValue({ data: { card, home: { ...home, banners: [{ imageUrl: source }] }, presentation }, error: null });
  const result = await read();
  const url = "/api/consumer/banner-media/qa/banner.webp";
  expect(result.data.banners[0].imageUrl).toBe(url);

  const res = { setHeader: vi.fn(), writeHead: vi.fn(), end: vi.fn() };
  const request = { method: "GET" } as IncomingMessage;
  expect(await handleConsumerCards(request, res as unknown as ServerResponse, new URL(url, "https://consumer.example"))).toBe(true);
  expect(res.writeHead).toHaveBeenCalledWith(200, expect.objectContaining({ "Content-Type": "image/webp" }));
  expect(res.end).toHaveBeenCalledWith(Buffer.from(image));
  expect(supabaseFetch).toHaveBeenCalledExactlyOnceWith(source, expect.objectContaining({ redirect: "error" }));
});

it("keeps the approved AI copy and appends one default after one to four matched AI banners", async () => {
  for (const count of [1,2,3,4,5,6]) {
    const banners=Array.from({length:count},(_,i)=>({
      title:"Banner "+i,imageUrl:"https://images.example/"+i+".webp",includeDefault:i===0,
      destinationType:"product",productId:"berry",detail:"Try chilled"
    }));
    rpc.mockResolvedValue({data:{card,presentation,home:{...home,banners,campaignIds:["matched"],products:[{id:"berry",price:"3.50"}]}}});
    const result=await read();
    const expected=banners.slice(0,5).map(b=>b.imageUrl);
    if(count<5)expected.push("/api/consumer/banner-media/default-banner.webp");
    expect(result.data.banners.map((b:{imageUrl:string})=>b.imageUrl)).toEqual(expected);
    expect(result.data.banners[0].detail).toBe("Try chilled");
  }
});

it.each([false,true])("limits local product placements to the card store, preserving activities when store lookup fails=%s",async failed=>{
  vi.stubEnv("NODE_ENV","development");
  vi.stubEnv("SUPABASE_URL","http://127.0.0.1:58531");
  vi.stubEnv("HOMMIO_CONSUMER_ORIGIN","http://127.0.0.1:5173");
  try {
    const one="11111111-1111-4111-8111-111111111111", two="22222222-2222-4222-8222-222222222222";
    const model={...home,campaignIds:["matched"],products:[{id:one,title:"Store A"},{id:two,title:"Store B"}],
      banners:[{...home.banners[0],destinationType:"product",productId:two},
        {...home.banners[0],destinationType:"activity",title:"Brand help"}]};
    rpc.mockImplementation(async name=>name==="hommio_card_catalog_products"
      ? failed ? {error:{message:"Temporary store lookup failure"}} : {data:[{id:one,store:{store_scope_id:"A"}}]}
      : {data:{card,home:model,presentation}});
    const page=await read();
    expect(page.status).toBe(200);
    expect(page.data.products.map((p:{id:string})=>p.id)).toEqual(failed?[]:[one]);
    expect(page.data.banners.map((p:{title:string})=>p.title)).toEqual(["Brand help"]);
    expect(page.data.commerce.products.length).toBe(failed?0:1);
    expect(page.data.initialHeroImage).toBeUndefined();
  } finally {vi.unstubAllEnvs();}
});

it.each([
  ['dtc', 'https://qa-shop.myshopify.com/collections/all?ref=card#more', 'https://shop.example/collections/all?ref=card#more'],
  ['dtc', 'http://qa-shop.myshopify.com/', 'https://shop.example/'],
  ['dtc', 'https://independent.example/', 'https://independent.example/'],
  ['dtc', 'https://old-shop.myshopify.com/', 'https://old-shop.myshopify.com/'],
  ['amazon', 'https://qa-shop.myshopify.com/', 'https://qa-shop.myshopify.com/'],
])('uses the same verified public storefront for the More title on %s (%s)', async (channel, websiteUrl, expected) => {
  const storefront = { domain: 'qa-shop.myshopify.com', origin: 'https://shop.example' };
  rpc.mockResolvedValue({data:{card:{...card,channel},home:{...home,channel,storefront,campaignIds:['matched']},
    presentation:{...presentation,appearance:{...presentation.appearance,websiteUrl}}},error:null});
  expect((await read()).data.appearance.websiteUrl).toBe(expected);
});

it("signals Toki navigation on the registered home without an extra wallet lookup", async () => {
  rpc.mockResolvedValue({data:{card:{...card,toki:true},home,presentation,communityAvailable:false},error:null});
  expect((await read()).data).toMatchObject({rewardsProvider:"toki"});
  expect(rpc).toHaveBeenCalledTimes(1);
});

it("identifies the rewards provider on deep links without loading home or a wallet", async () => {
  cardContext.mockResolvedValueOnce({ ...card, toki: true });
  expect(await read("?view=rewards-provider")).toEqual({status:200,data:{sn:card.sn,rewardsProvider:"toki"}});
  expect(rpc).not.toHaveBeenCalled();
});

it('records anonymous Toki card opens without invalidating an unchanged wallet',async()=>{
  const {Readable}=await import('node:stream');
  cardContext.mockResolvedValue({...card,toki:true});
  rpc.mockResolvedValue({data:{result:{recorded:true},awards:[]},error:null});
  const req=Object.assign(Readable.from([Buffer.from(JSON.stringify({id:'429cecfd-7af7-4436-97ea-f6eff938ab84',name:'open_card'}))]),{method:'POST',headers:{'content-type':'application/json'}});
  const res={setHeader:vi.fn(),writeHead:vi.fn(),end:vi.fn()};
  await handleConsumerCards(req as unknown as IncomingMessage,res as unknown as ServerResponse,new URL('https://consumer.example/api/consumer/cards/QA-CARD/events'));
  expect(rpc).toHaveBeenCalledWith('hommio_toki_native_card_action',expect.objectContaining({p_hash:null}));
  expect(res.setHeader).toHaveBeenCalledWith('X-Hommio-Wallet-Changed','0');
});

it("keeps the platform artwork and offers a tracked store visit only for an unconfigured DTC default", async () => {
  const storefront = { domain: "brand.myshopify.com", origin: "https://shop.example" };
  const current = { ...presentation, storefront, shopOrigins: [storefront.origin, "https://" + storefront.domain, "https://" + storefront.domain] };
  const query = { ...from(), order: vi.fn().mockReturnThis(), retry: vi.fn().mockReturnThis() };
  from.mockReturnValue(query);
  const page = async (settings: typeof current, channel = "dtc") => {
    rpc.mockResolvedValue({ data: { card: { ...card, channel }, home: { ...home, channel, campaignIds: [], banners: [] },
      presentation: settings, communityAvailable: false }, error: null });
    return (await read()).data.banners;
  };
  const imageUrl = "/api/consumer/banner-media/default-banner.webp";
  expect(await page(current)).toMatchObject([{ imageUrl, ctaLabel: "Visit store", destinationType: "activity",
    url: "https://shop.example/?utm_source=card" }]);
  expect(await page({ ...current, dtcTag: "" })).toMatchObject([{ imageUrl, ctaLabel: null, url: null }]);
  expect(await page({ ...current, shopOrigins: ["https://other.example"] })).toMatchObject([{ imageUrl, url: null }]);
  expect(await page({ ...current, shopOrigins: [storefront.origin, "https://" + storefront.domain, "https://new.myshopify.com"] }))
    .toMatchObject([{ imageUrl, url: null }]);
  expect(await page(current, "amazon")).toMatchObject([{ imageUrl, url: null }]);
  query.maybeSingle.mockResolvedValue({ data: { payload: { imageUrl, destinations: { dtc: null } } }, error: null });
  expect(await page(current)).toMatchObject([{ imageUrl, ctaLabel: null, url: null }]);
  query.maybeSingle.mockResolvedValue({ data: { payload: { imageUrl: "https://images.example/custom.webp" } }, error: null });
  expect(await page(current)).toMatchObject([{ imageUrl: "https://images.example/custom.webp", url: null }]);
});
