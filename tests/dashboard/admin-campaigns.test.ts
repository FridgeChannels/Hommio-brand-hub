import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  audienceOptions,
  listCampaigns,
  openCampaignCard,
  campaignBannersForCard,
  campaignSurveyForCard,
  saveCampaign,
} from "../../src/brand-console/admin-campaigns.js";
import { saveSurvey, submitSurveyCard } from "../../src/brand-console/admin-surveys.js";
import { createWorkspace, importKlaviyoEvent } from "../../src/brand-console/workflows.js";
import { addBox, addDimension, connectToki } from "../../src/hommio/brand-console.js";
import type { Workspace } from "../../src/brand-console/workflows.js";

const admin = readFileSync(new URL("../../src/dashboard/components/admin.jsx", import.meta.url), "utf8");
const campaignsPage = readFileSync(new URL("../../src/dashboard/components/brand-campaigns.jsx", import.meta.url), "utf8");
const editorPage = readFileSync(new URL("../../src/dashboard/components/brand-campaign-editor.jsx", import.meta.url), "utf8");
const nav = readFileSync(new URL("../../src/dashboard/lib/brand-admin-nav.js", import.meta.url), "utf8");
const apiSource = readFileSync(new URL("../../src/brand-console/admin-campaigns.ts", import.meta.url), "utf8");
const routeSource = readFileSync(new URL("../../src/index.ts", import.meta.url), "utf8");
const html = readFileSync(new URL("../../src/dashboard/admin.html", import.meta.url), "utf8");

const STARTS = "2026-06-01T00:00:00.000Z";
const ENDS = "2026-06-30T23:59:59.000Z";
const BEFORE = new Date("2026-05-31T12:00:00.000Z");
const DURING = new Date("2026-06-15T12:00:00.000Z");
const AFTER = new Date("2026-07-01T12:00:00.000Z");

function heroTitle(result: { blocks: { block_type: string; payload: unknown }[] }) {
  const hero = result.blocks.find((block) => block.block_type === "hero");
  const payload = hero?.payload;
  if (!payload || typeof payload !== "object" || !("title" in payload)) return null;
  return String((payload as { title: unknown }).title);
}

function purchased(workspace: Workspace) {
  return workspace.orders.map((order) => ({
    id: order.id,
    modules: [...order.modules],
    template: order.template,
    quantity: order.quantity,
  }));
}

function withBoxB(workspace: Workspace) {
  const boxA = workspace.console.boxes[0];
  const boxB = addBox(workspace.console, "dtc-1");
  workspace.cards.push({ sn: "SN-B1", boxId: boxB.id });
  workspace.facts["SN-B1"] = { batch: boxB.id };
  return { boxA, boxB };
}

function draft(
  boxId: string,
  offer: { kind: "coupon" | "store_promotion"; id: string },
  extras: Record<string, unknown> = {},
) {
  return {
    name: "Box A launch",
    startsAt: STARTS,
    endsAt: ENDS,
    audience: [{ kind: "batch", boxId }],
    blocks: [
      { block_type: "hero", payload: { title: "Box A hero" } },
      { block_type: "recommended_products", payload: { products: ["Strawberry bar"] } },
      { block_type: "offer", payload: offer },
    ],
    ...extras,
  };
}

describe("Admin Campaigns", () => {
  it("orders the first five eligible Banners and rejects overlapping survey rewards", () => {
    const workspace = createWorkspace();
    const { boxA } = withBoxB(workspace);
    const product = workspace.products.find(item => item.channel === "dtc")!;
    const survey = saveSurvey(workspace, "dtc", { title: "Tasting", startsAt: STARTS, endsAt: ENDS,
      audience: [{ kind: "batch", boxId: boxA.id }], questions: [{ prompt: "Loved it?", required: true, options: ["Yes", "No"] }] });
    const make = (priority: number, reward = false) => ({ name: `Tasting ${priority}`, startsAt: STARTS, endsAt: ENDS, priority,
      audience: [{ kind: "batch", boxId: boxA.id }], blocks: [
        { block_type: "banner", payload: { productIds: priority % 2 === 0 ? [product.id] : [], imageUrl: "https://example.com/banner.png", alt: "Banner", targetUrl: "https://example.com/product" } },
        ...(reward ? [{ block_type: "survey_coupon_reward", payload: { surveyId: survey.id, couponId: "c-dtc" } }] : []),
      ] });
    for (const priority of [6, 3, 1, 5, 4, 2]) saveCampaign(workspace, "dtc", make(priority, priority === 1));
    expect(campaignBannersForCard(workspace, "SN-A1", DURING).map(banner => banner.priority)).toEqual([1, 2, 3, 4, 5]);
    expect(campaignBannersForCard(workspace, "SN-A1", DURING)[0].productIds).toEqual([]);
    expect(campaignBannersForCard(workspace, "SN-B1", DURING)).toEqual([]);
    expect(campaignBannersForCard(workspace, "SN-A1", AFTER)).toEqual([]);
    expect(() => saveCampaign(workspace, "dtc", make(7, true))).toThrow(/survey.*linked/i);
    expect(campaignSurveyForCard(workspace, "SN-A1", DURING)).toEqual([{ campaignId: "camp-3", surveyId: survey.id, couponId: "c-dtc" }]);
    submitSurveyCard(workspace, { surveyId: survey.id, sn: "SN-A1", answers: [{ questionId: survey.questions[0].id, option: "Yes" }] }, DURING);
    expect(campaignSurveyForCard(workspace, "SN-A1", DURING)).toEqual([]);
  });
  it("rejects two banners in one campaign before replacing published content", () => {
    const workspace = createWorkspace();
    const body = draft(workspace.console.boxes[0].id, { kind: "coupon", id: "c-dtc" });
    const saved = saveCampaign(workspace, "dtc", body);
    expect(() => saveCampaign(workspace, "dtc", {
      ...body,
      id: saved.id,
      blocks: [...body.blocks, { block_type: "hero", payload: { title: "Second banner" } }],
    })).toThrow(/exactly one banner/i);
    expect(listCampaigns(workspace, "dtc")).toEqual([saved]);
  });

  it("accepts one catalog product or one HTTPS activity URL as the banner destination", () => {
    const workspace = createWorkspace();
    const body = draft(workspace.console.boxes[0].id, { kind: "coupon", id: "c-dtc" });
    const publish = (payload: Record<string, unknown>) => saveCampaign(workspace, "dtc", {
      ...body, blocks: [{ block_type: "hero", payload: { title: "Banner", ...payload } }],
    });
    expect(publish({ destinationType: "activity", url: "https://brand.example/campaigns/summer" }).blocks[0]?.payload)
      .toMatchObject({ destinationType: "activity", url: "https://brand.example/campaigns/summer" });
    expect(() => publish({ destinationType: "activity", url: "http://brand.example/" })).toThrow(/destination/i);
    expect(() => publish({ destinationType: "product", productId: [] })).toThrow(/one product/i);
  });

  it("hits campaign content for a box A serial during the window, and default content for box B", () => {
    const workspace = createWorkspace();
    const { boxA } = withBoxB(workspace);
    const saved = saveCampaign(workspace, "dtc", draft(boxA.id, { kind: "coupon", id: "c-dtc" }));

    const inA = openCampaignCard(workspace, "SN-A1", DURING);
    const inB = openCampaignCard(workspace, "SN-B1", DURING);

    expect(saved.status).toBe("published");
    expect(inA.phase).toBe("campaign");
    expect(inA.campaignId).toBe(saved.id);
    expect(inA.blocks.map((block) => block.block_type)).toEqual(["hero", "recommended_products", "offer"]);
    expect(heroTitle(inA)).toBe("Box A hero");
    expect(inA.blocks.find((block) => block.block_type === "offer")?.payload).toEqual({ kind: "coupon", id: "c-dtc" });
    expect(inA.blocks.find((block) => block.block_type === "recommended_products")?.payload).toEqual({
      products: ["Strawberry bar"],
    });

    expect(inB.phase).toBe("default");
    expect(inB.campaignId).toBeNull();
    expect(heroTitle(inB)).toBe("Default");
    expect(inB.blocks.find((block) => block.block_type === "offer")?.payload).toBeNull();
  });

  it("shows campaign content for the same serial only during the window", () => {
    const workspace = createWorkspace();
    const boxA = workspace.console.boxes[0];
    saveCampaign(workspace, "dtc", draft(boxA.id, { kind: "coupon", id: "c-dtc" }));

    expect(openCampaignCard(workspace, "SN-A1", BEFORE).phase).toBe("default");
    expect(heroTitle(openCampaignCard(workspace, "SN-A1", BEFORE))).toBe("Default");
    expect(openCampaignCard(workspace, "SN-A1", new Date(Date.parse(STARTS) - 1)).phase).toBe("default");

    expect(openCampaignCard(workspace, "SN-A1", new Date(STARTS)).phase).toBe("campaign");
    expect(heroTitle(openCampaignCard(workspace, "SN-A1", DURING))).toBe("Box A hero");
    expect(openCampaignCard(workspace, "SN-A1", new Date(ENDS)).phase).toBe("campaign");

    expect(openCampaignCard(workspace, "SN-A1", AFTER).phase).toBe("default");
    expect(heroTitle(openCampaignCard(workspace, "SN-A1", AFTER))).toBe("Default");
    expect(openCampaignCard(workspace, "SN-A1", new Date(Date.parse(ENDS) + 1)).phase).toBe("default");
  });

  it("rejects a save that submits feature modules or a product template, and leaves purchased config unchanged", () => {
    const workspace = createWorkspace();
    const boxA = workspace.console.boxes[0];
    const before = purchased(workspace);
    const body = draft(boxA.id, { kind: "coupon", id: "c-dtc" });

    expect(() => saveCampaign(workspace, "dtc", { ...body, modules: ["Quikr"] })).toThrow(
      "Purchased modules and the product template cannot be changed",
    );
    expect(() => saveCampaign(workspace, "dtc", { ...body, featureModules: ["Rewards"] })).toThrow(
      "Purchased modules and the product template cannot be changed",
    );
    expect(() => saveCampaign(workspace, "dtc", { ...body, template: "Other" })).toThrow(
      "Purchased modules and the product template cannot be changed",
    );
    expect(() => saveCampaign(workspace, "dtc", { ...body, productTemplate: "Other" })).toThrow(
      "Purchased modules and the product template cannot be changed",
    );

    expect(purchased(workspace)).toEqual(before);
    expect(listCampaigns(workspace, "dtc")).toEqual([]);
  });

  it("rejects an offer that uses another channel's coupon or a disabled coupon", () => {
    const workspace = createWorkspace();
    const boxA = workspace.console.boxes[0];
    expect(() => saveCampaign(workspace, "dtc", draft(boxA.id, { kind: "coupon", id: "c-amz" }))).toThrow(
      "Offer must belong to this channel",
    );
    expect(listCampaigns(workspace, "dtc")).toEqual([]);

    const disabled = createWorkspace();
    const coupon = disabled.coupons.find((item) => item.id === "c-dtc");
    expect(coupon?.enabled).toBe(true);
    coupon!.enabled = false;
    expect(() => saveCampaign(disabled, "dtc", draft(disabled.console.boxes[0].id, { kind: "coupon", id: "c-dtc" }))).toThrow(
      "Offer must belong to this channel",
    );
    expect(listCampaigns(disabled, "dtc")).toEqual([]);
    expect(disabled.coupons.find((item) => item.id === "c-dtc")?.enabled).toBe(false);
  });

  it("saves this channel's coupon or this channel's store promotion into the content", () => {
    const workspace = createWorkspace();
    const boxA = workspace.console.boxes[0];
    const couponCampaign = saveCampaign(workspace, "dtc", draft(boxA.id, { kind: "coupon", id: "c-dtc" }));
    const promotionCampaign = saveCampaign(workspace, "dtc", {
      ...draft(boxA.id, { kind: "store_promotion", id: "promo-1" }),
      name: "Store promotion launch",
      priority: 2,
      blocks: [
        { block_type: "hero", payload: { title: "Promotion hero" } },
        { block_type: "recommended_products", payload: { products: ["Strawberry bar"] } },
        { block_type: "offer", payload: { kind: "store_promotion", id: "promo-1" } },
      ],
    });

    expect(couponCampaign.blocks.find((block) => block.block_type === "offer")?.payload).toEqual({
      kind: "coupon",
      id: "c-dtc",
    });
    expect(promotionCampaign.blocks.find((block) => block.block_type === "offer")?.payload).toEqual({
      kind: "store_promotion",
      id: "promo-1",
    });
    expect(listCampaigns(workspace, "dtc").map((item) => item.id)).toEqual([couponCampaign.id, promotionCampaign.id]);
    expect(openCampaignCard(workspace, "SN-A1", DURING).blocks.find((block) => block.block_type === "offer")?.payload).toEqual({
      kind: "store_promotion",
      id: "promo-1",
    });
  });

  it("removes a disabled city dimension from audience options and leaves other published campaigns unchanged", () => {
    const workspace = createWorkspace();
    workspace.facts["SN-A1"] = { ...workspace.facts["SN-A1"], shopping_ingredient: "yogurt" };
    expect(audienceOptions(workspace, "dtc").dimensions.map((item) => item.key)).toContain("city");

    const saved = saveCampaign(workspace, "dtc", {
      name: "Yogurt",
      startsAt: STARTS,
      endsAt: ENDS,
      audience: [{ kind: "dimension", dimensionKey: "shopping_ingredient", value: "yogurt" }],
      blocks: [
        { block_type: "hero", payload: { title: "Ingredient hero" } },
        { block_type: "recommended_products", payload: { products: ["Yogurt"] } },
        { block_type: "offer", payload: { kind: "coupon", id: "c-dtc" } },
      ],
    });
    const before = openCampaignCard(workspace, "SN-A1", DURING);
    expect(before.phase).toBe("campaign");
    expect(heroTitle(before)).toBe("Ingredient hero");

    const city = workspace.console.dimensions.find((item) => item.key === "city");
    expect(city?.filterable).toBe(true);
    city!.filterable = false;

    expect(audienceOptions(workspace, "dtc").dimensions.map((item) => item.key)).not.toContain("city");
    expect(audienceOptions(workspace, "dtc").dimensions.map((item) => item.key)).toContain("shopping_ingredient");
    expect(() => saveCampaign(workspace, "dtc", {
      name: "By city",
      startsAt: STARTS,
      endsAt: ENDS,
      audience: [{ kind: "dimension", dimensionKey: "city", value: "Austin" }],
      blocks: saved.blocks,
    })).toThrow("Audience dimension is not available");

    expect(openCampaignCard(workspace, "SN-A1", DURING)).toEqual(before);
    expect(listCampaigns(workspace, "dtc")).toEqual([saved]);
  });

  it("shows a new filterable dimension in audience options without a dimension-specific rule", () => {
    const workspace = createWorkspace();
    addDimension(workspace.console, { key: "fridge_zone", channels: ["dtc", "amazon"], filterable: true });
    expect(audienceOptions(workspace, "dtc").dimensions.map((item) => item.key)).toContain("fridge_zone");
    expect(audienceOptions(workspace, "amazon").dimensions.map((item) => item.key)).toContain("fridge_zone");
    expect(apiSource).toContain("snHitsCampaign");
    expect(apiSource).not.toContain("fridge_zone");
    expect(apiSource).not.toContain("magnet_brand_param");

    workspace.facts["SN-A1"] = { ...workspace.facts["SN-A1"], fridge_zone: "top" };
    saveCampaign(workspace, "dtc", {
      name: "Top shelf",
      startsAt: STARTS,
      endsAt: ENDS,
      audience: [{ kind: "dimension", dimensionKey: "fridge_zone", value: "top" }],
      blocks: [
        { block_type: "hero", payload: { title: "Zone hero" } },
        { block_type: "recommended_products", payload: { products: ["Strawberry bar"] } },
        { block_type: "offer", payload: { kind: "coupon", id: "c-dtc" } },
      ],
    });

    expect(heroTitle(openCampaignCard(workspace, "SN-A1", DURING))).toBe("Zone hero");
    expect(openCampaignCard(workspace, "SN-A2", DURING).phase).toBe("default");
  });

  it("adds a Klaviyo event to audience options, then hides it without rewriting an older campaign", () => {
    const workspace = createWorkspace();
    importKlaviyoEvent(workspace, "Opened email");
    expect(audienceOptions(workspace, "dtc").dimensions.map((item) => item.key)).toContain("klaviyo_opened_email");

    const boxA = workspace.console.boxes[0];
    const saved = saveCampaign(workspace, "dtc", draft(boxA.id, { kind: "coupon", id: "c-dtc" }));
    const before = openCampaignCard(workspace, "SN-A1", DURING);

    const added = workspace.console.dimensions.find((item) => item.key === "klaviyo_opened_email");
    added!.filterable = false;
    expect(audienceOptions(workspace, "dtc").dimensions.map((item) => item.key)).not.toContain("klaviyo_opened_email");
    expect(openCampaignCard(workspace, "SN-A1", DURING)).toEqual(before);
    expect(listCampaigns(workspace, "dtc")[0].audience).toEqual(saved.audience);
    expect(listCampaigns(workspace, "dtc")[0].blocks).toEqual(saved.blocks);
  });

  it("keeps DTC campaigns off the Amazon list", () => {
    const workspace = createWorkspace();
    const boxA = workspace.console.boxes[0];
    const saved = saveCampaign(workspace, "dtc", draft(boxA.id, { kind: "coupon", id: "c-dtc" }));
    const amazon = saveCampaign(workspace, "amazon", {
      name: "Amazon launch",
      startsAt: STARTS,
      endsAt: ENDS,
      audience: [{ kind: "dimension", dimensionKey: "city", value: "Dallas" }],
      blocks: [
        { block_type: "hero", payload: { title: "Amazon hero" } },
        { block_type: "recommended_products", payload: { products: ["Amazon bar"] } },
        { block_type: "offer", payload: { kind: "coupon", id: "c-amz" } },
        { block_type: "seasonal_note", payload: { text: "Summer" } },
      ],
    });

    expect(listCampaigns(workspace, "dtc").map((item) => item.id)).toEqual([saved.id]);
    expect(listCampaigns(workspace, "amazon").map((item) => item.id)).toEqual([amazon.id]);
    expect(listCampaigns(workspace, "dtc").map((item) => item.name)).not.toContain("Amazon launch");
    expect(amazon.blocks.find((block) => block.block_type === "seasonal_note")?.payload).toEqual({ text: "Summer" });
    expect(audienceOptions(workspace, "dtc").coupons.map((item) => item.id)).toEqual(["c-dtc"]);
    expect(audienceOptions(workspace, "dtc").coupons.map((item) => item.id)).not.toContain("c-amz");
    expect(audienceOptions(workspace, "amazon").coupons.map((item) => item.id)).toEqual(["c-amz"]);
    expect(audienceOptions(workspace, "dtc").promotions.map((item) => item.id)).toEqual(["promo-1"]);
    expect(audienceOptions(workspace, "amazon").promotions).toEqual([]);
    expect(audienceOptions(workspace, "amazon").batches).toEqual([]);
  });
});

describe("Admin Campaigns pages", () => {
  it("replaces the campaign placeholders with channel-scoped pages", () => {
    expect(admin).toMatch(/<BrandCampaignsPage[^>]*channel=\{channel\}/);
    expect(admin).toMatch(/<BrandCampaignEditorPage[^>]*channel=\{channel\}/);
    expect(campaignsPage).toContain("window.BrandCampaignsPage = BrandCampaignsPage");
    expect(editorPage).toContain("window.BrandCampaignEditorPage = BrandCampaignEditorPage");
    expect(campaignsPage).toContain("/api/admin/campaigns");
    expect(editorPage).toContain("/api/admin/campaigns");
    expect(campaignsPage).toContain("data-campaign-id");
    expect(campaignsPage).toContain("data-block-type");
    expect(campaignsPage).toContain("data-offer-kind");
    expect(editorPage).toContain('data-block-type="banner"');
    expect(editorPage).toContain('data-block-type="survey_coupon_reward"');
    expect(editorPage).not.toContain('data-block-type="recommended_products"');
    expect(readFileSync(new URL("../../src/dashboard/components/featured-product-list.jsx", import.meta.url),"utf8")).toContain("/api/admin/for-you");
    expect(editorPage).toContain("data-audience-batch");
    expect(editorPage).toContain("data-audience-dimension");
    expect(editorPage).not.toContain("Purchased modules");
    expect(editorPage).not.toContain("Product template");
    expect(editorPage).not.toContain("featureModules");
    expect(editorPage).not.toContain("productTemplate");
    expect(editorPage).not.toContain("/console");
    expect(editorPage).not.toContain("/hommio");
    expect(nav).not.toMatch(/\n  campaigns: \{/);
    expect(nav).not.toMatch(/\n  "campaign-editor": \{/);
    expect(routeSource).toContain("handleAdminCampaignsApi");
    expect(routeSource).toContain("/api/admin/campaigns");
    expect(html).toContain("brand-campaigns.jsx");
    expect(html).toContain("brand-campaign-editor.jsx");
    expect(apiSource).toContain("publishOffer");
    expect(apiSource).not.toContain("magnet_brand_param");
  });

  it("offers membership tier only after Shopify and Toki are both connected", () => {
    const workspace = createWorkspace();
    const boxId = workspace.console.boxes[0].id;
    const keys = () => audienceOptions(workspace, "dtc").dimensions.map((item) => item.key);
    expect(keys()).not.toContain("membership_tier");
    workspace.shopifyConnected = true;
    expect(keys()).not.toContain("membership_tier");
    connectToki(workspace.console);
    expect(keys()).toContain("membership_tier");
    expect(audienceOptions(workspace, "dtc").dimensions.find((item) => item.key === "membership_tier")?.label).toBe("Membership tier");
    expect(audienceOptions(workspace, "amazon").dimensions.map((item) => item.key)).not.toContain("membership_tier");
    expect(() => saveCampaign(workspace, "dtc", draft(boxId, { kind: "coupon", id: "c-dtc" }, {
      audience: [{ kind: "dimension", dimensionKey: "membership_tier", value: "Gold" }],
    }))).not.toThrow();
    const disconnected = createWorkspace();
    expect(() => saveCampaign(disconnected, "dtc", draft(disconnected.console.boxes[0].id, { kind: "coupon", id: "c-dtc" }, {
      audience: [{ kind: "dimension", dimensionKey: "membership_tier", value: "Gold" }],
    }))).toThrow(/not available/i);
    expect(editorPage).toContain("dimension.label");
  });
});
