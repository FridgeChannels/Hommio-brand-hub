import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { Readable } from "node:stream";
import { createClient } from "@supabase/supabase-js";
import { recipePublication, readRecipeContent } from "../../src/repositories/hommio-recipes.repo.js";
import { handleAdminRecipesApi } from "../../src/api/admin-recipes.js";

const mocks = vi.hoisted(() => ({ db: vi.fn() }));
vi.mock("../../src/clients/supabase.client.js", () => ({ getSupabase: mocks.db }));
vi.mock("../../src/api/tenant-context.js", () => ({
  getRequestCustomerId: async () => 826,
  assertRequestCanWriteConfig: async () => {},
}));

const ingredient = { name: "Greek yogurt", quantity: "0.75", unit: "Cup", note: "Chilled", aliases: ["yogurt"], productId: "", hint: "" };
const content = { description: "A quick yogurt bowl.", totalTime: "15", servings: "2", thumbnailUrl: null,
  ingredients: [ingredient], instructions: ["Stir the yogurt.", "Serve chilled."] };
const recipe = { enabled: true, title: "Yogurt bowl", imageUrl: "https://example.com/bowl.webp", content };
const record = (value: ReturnType<typeof recipePublication>) => ({
  id: "123", title: value.p_title, imageUrl: value.p_image_url, enabled: value.p_enabled, body: value.p_body,
  ingredients: value.p_ingredients.map(line => ({ ...line, product: null })),
});

describe("structured recipe editing on the current publication contract", () => {
  it("saves and restores an incomplete draft without exposing storage placeholders", () => {
    const saved = recipePublication({ enabled: false, title: "", content: { ...content,
      totalTime: "", ingredients: [{ ...ingredient, name: "", unit: "", quantity: "" }], instructions: [""] } });
    expect(saved.p_enabled).toBe(false);
    const view = readRecipeContent(record(saved), true);
    expect(view.title).toBe("");
    expect(view.content?.ingredients[0]).toMatchObject({ name: "", quantity: "", note: "Chilled" });
    expect(view.content?.instructions).toEqual([""]);
  });

  it("validates publish and preserves legacy consumer copy while exposing structured data", () => {
    expect(() => recipePublication({ ...recipe, imageUrl: null })).toThrow(/image/i);
    expect(() => recipePublication({ ...recipe, content: { ...content, ingredients: [{ ...ingredient, quantity: "0" }] } })).toThrow(/quantity/i);
    const view = readRecipeContent(record(recipePublication(recipe)), false);
    expect(view.body).toContain("Stir the yogurt.");
    expect(view.ingredients[0]).toMatchObject({ name: ingredient.name, amount: "¾ Cup", quantity: 0.75, unit: "Cup", note: "Chilled" });
    expect(view).toMatchObject({ servings: 2, totalTime: 15, instructions: [{ description: "Stir the yogurt.", icon: "blend" }, { description: "Serve chilled.", icon: "utensils" }] });
    const legacy = { ...record(recipePublication(recipe)), body: "An old recipe", title: "Legacy" };
    expect(readRecipeContent(legacy, false)).toEqual(legacy);
  });

  it("loads a dedicated editor and routes previews through Engagement", () => {
    const html = readFileSync("docs/design/brand-hub-v1.1/index.html", "utf8");
    expect(html).toContain("./recipe-editor.js");
    expect(html).toContain("./engagement-preview.js");
    const source = readFileSync("docs/design/brand-hub-v1.1/recipe-editor.js", "utf8");
    for (const text of ["Back to Recipes", "Save Draft", "Save Changes", "H.openExperiencePreview(", "H.previewPath({ mode: 'recipe'"]) {
      expect(source).toContain(text);
    }
    const preview = readFileSync("docs/design/brand-hub-v1.1/engagement-preview.js", "utf8");
    expect(preview).toContain("H.consumerPreview(");
  });
});

it("offers and saves an eligible imported ingredient product without a purchase URL", async () => {
  const product = { id: "c0d0cc35-a640-460a-8000-51e4d4cae009", title: "Greek Yogurt", image_url: null, asin: null, url: null };
  const otherBrand = "c0d0cc35-a640-460a-8000-51e4d4cae010";
  const requests: URL[] = [];
  const writes: unknown[] = [];
  mocks.db.mockReturnValue(createClient("https://testing.supabase.co", "test", { global: { fetch: async (input, init) => {
    const url = new URL(String(input));
    if (url.pathname.endsWith("/rpc/hommio_save_recipe_publication")) {
      writes.push(JSON.parse(String(init?.body)));
      return Response.json("c0d0cc35-a640-460a-8000-51e4d4cae011");
    }
    requests.push(url);
    const requestedIds = url.searchParams.get("id");
    return Response.json(url.searchParams.has("url") || requestedIds && !requestedIds.includes(product.id) ? [] : [product]);
  } } }));

  async function request(query: string, body?: Record<string, unknown>) {
    const pathname = "/api/admin/recipes";
    const url = new URL(`http://localhost${pathname}?view=published&channel=dtc${query}`);
    const req = Object.assign(Readable.from(body ? [Buffer.from(JSON.stringify(body))] : []), { method: body ? "POST" : "GET", headers: {} });
    let status = 0;
    let payload: unknown;
    const res = { setHeader: vi.fn(), writeHead(code: number) { status = code; }, end(value: string) { payload = JSON.parse(value); } };
    await handleAdminRecipesApi(req as unknown as IncomingMessage, res as unknown as ServerResponse, pathname, url);
    return { status, payload };
  }
  const save = (productId: string) => request("&response=receipt", { ...recipe, channel: "dtc", content: {
    ...content, ingredients: [{ ...ingredient, productId }],
  } });
  await expect(request("&scope=products")).resolves.toEqual({ status: 200, payload: {
    products: [{ id: product.id, title: product.title, image_url: null, asin: null }],
  } });
  await expect(save(product.id)).resolves.toMatchObject({ status: 200 });
  await expect(save(otherBrand)).resolves.toMatchObject({ status: 400, payload: { error: "Choose an available product on this brand and channel" } });
  expect(writes).toHaveLength(1);
  expect(writes[0]).toMatchObject({ p_customer: 826, p_channel: "dtc", p_ingredients: [{ productId: product.id }] });
  for (const url of requests) {
    expect(url.pathname).toBe("/rest/v1/hommio_product");
    expect(url.searchParams.get("customer_id")).toBe("eq.826");
    expect(url.searchParams.get("channel")).toBe("eq.dtc");
    expect(url.searchParams.get("or")).toContain("status.not.in.(draft,archived)");
  }
});
