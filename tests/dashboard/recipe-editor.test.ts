import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { Readable } from "node:stream";
import { createClient } from "@supabase/supabase-js";
import sharp from "sharp";
import { recipePublication, readRecipeContent, type PublishedRecipe } from "../../src/repositories/hommio-recipes.repo.js";
import { handleAdminRecipesApi } from "../../src/api/admin-recipes.js";

const mocks = vi.hoisted(() => ({ db: vi.fn(), upload: vi.fn(), authorizeWrite: vi.fn() }));
vi.mock("../../src/clients/supabase.client.js", () => ({ getSupabase: mocks.db }));
vi.mock("../../src/brand-collect/lib/storage.js", () => ({ uploadImage: mocks.upload, isImageStorageConfigured: () => true }));
vi.mock("../../src/api/tenant-context.js", () => ({
  getRequestCustomerId: async () => 826,
  assertRequestCanWriteConfig: mocks.authorizeWrite,
}));

const ingredient = { name: "Greek yogurt", quantity: "0.75", unit: "Cup", note: "Chilled", aliases: ["yogurt"], productId: "", hint: "" };
const content = { description: "A quick yogurt bowl.", totalTime: "15", servings: "2", thumbnailUrl: null,
  ingredients: [ingredient], instructions: ["Stir the yogurt.", "Serve chilled."] };
const recipe = { enabled: true, title: "Yogurt bowl", imageUrl: "https://example.com/bowl.webp", content };
const record = (value: ReturnType<typeof recipePublication>): PublishedRecipe => ({
  id: "123", title: value.p_title, imageUrl: value.p_image_url, enabled: value.p_enabled, body: value.p_body,
  ingredients: value.p_ingredients.map(line => ({ ...line, product: null })),
});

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

  it("loads a dedicated editor and routes saved previews through Settings", () => {
    const html = readFileSync("docs/design/brand-hub-v1.1/index.html", "utf8");
    expect(html).toContain("./recipe-editor.js");
    expect(html).toContain("./engagement-preview.js");
    const source = readFileSync("docs/design/brand-hub-v1.1/recipe-editor.js", "utf8");
    for (const text of ["Back to Recipes", "Save Draft", "Save Changes", "H.openRecipePreview(editor.id, 'editor')"]) {
      expect(source).toContain(text);
    }
    const preview = readFileSync("docs/design/brand-hub-v1.1/engagement-preview.js", "utf8");
    expect(preview).toContain("H.consumerPreview(");
    expect(preview).toContain("/brand/settings/preview");
  });
});

it("uploads an ingredient image and persists its URL by ingredient in the recipe body", async () => {
  const url = "https://example.test/recipes/826/ingredients/yogurt.webp";
  const image = "data:image/png;base64," + (await sharp({ create: { width: 720, height: 600, channels: 3, background: "#f6e3c9" } }).png().toBuffer()).toString("base64");
  mocks.upload.mockResolvedValue(url);
  mocks.authorizeWrite.mockClear();
  const rpc = vi.fn().mockResolvedValue({ data: "4e8cbc83-891a-4a70-937c-a88e0665c1fc", error: null });
  mocks.db.mockReturnValue({ rpc });

  await expect(request("&asset=ingredient", { channel: "amazon", image })).resolves.toMatchObject({ status: 400 });
  await expect(request("&asset=ingredient", { channel: "dtc", image: "data:image/png;base64,YWJj" })).resolves.toMatchObject({ status: 400 });
  expect(mocks.upload).not.toHaveBeenCalled();
  await expect(request("&asset=ingredient", { channel: "dtc", image })).resolves.toEqual({ status: 200, payload: { imageUrl: url } });
  expect(mocks.authorizeWrite).toHaveBeenCalledTimes(3);
  expect(rpc).not.toHaveBeenCalled();
  const [[storedImage, folder]] = mocks.upload.mock.calls;
  expect(folder).toBe("recipes/826/ingredients");
  expect(storedImage).toMatch(/^data:image\/webp;base64,/);
  await expect(sharp(Buffer.from(storedImage.split(",")[1], "base64")).metadata()).resolves.toMatchObject({ format: "webp", width: 480, height: 480 });

  await expect(request("&response=receipt", { ...recipe, channel: "dtc", content: { ...content, ingredients: [
    { ...ingredient, imageUrl: url }, { ...ingredient, name: "Banana", imageUrl: null },
  ] } })).resolves.toMatchObject({ status: 200 });
  const [rpcName, saved] = rpc.mock.calls[0];
  expect(rpcName).toBe("hommio_save_recipe_publication");
  expect(saved).toMatchObject({ p_image_url: recipe.imageUrl, p_customer: 826, p_channel: "dtc" });
  expect(JSON.parse(saved.p_body.split("\n")[1]).ingredients.map((line: { imageUrl: string | null }) => line.imageUrl)).toEqual([url, null]);
  const stored = record(saved);
  stored.ingredients[0].product = { id: "product", title: "Paired product", imageUrl: "https://example.test/product.webp", price: null, url: null };
  expect(readRecipeContent(stored, true).content?.ingredients[0].imageUrl).toBe(url);
  expect(readRecipeContent(stored, false).ingredients.map(line => line.imageUrl)).toEqual([url, "/media/recipes/cutouts/banana.webp"]);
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

it("counts the entire recipe description in Unicode characters for drafts and publish",()=>{
  for (const enabled of [false,true]) {
    const write=(description:string)=>recipePublication({...recipe,enabled,content:{...content,description}});
    expect(()=>write("🥤".repeat(250))).not.toThrow();
    expect(()=>write("a".repeat(250)+" ")).toThrow(/description/i);
    expect(()=>write("b".repeat(321))).toThrow(/description/i);
  }
});
