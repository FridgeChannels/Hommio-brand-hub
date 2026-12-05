import type { IncomingMessage, ServerResponse } from "node:http";
import { Readable } from "node:stream";
import { expect, it, vi } from "vitest";
import { handleAdminRecipesApi } from "../../src/api/admin-recipes.js";
import { handleConsumerCards } from "../../src/api/consumer-cards.js";

const mocks = vi.hoisted(() => ({ customer: vi.fn(), db: vi.fn() }));
vi.mock("../../src/api/tenant-context.js", () => ({ getRequestCustomerId: mocks.customer, assertRequestCanWriteConfig: vi.fn() }));
vi.mock("../../src/clients/supabase.client.js", () => ({ getSupabase: mocks.db }));

const recipeId = "336f2521-44fe-4e24-9cf0-48b05466eaa9";
const savedRecipe = {
  id: recipeId, title: "Saved bowl", body: "Stir.", imageUrl: "/media/recipes/bowl.webp", enabled: false, ingredients: [],
};
const request = (method: string, customer: number, body?: unknown) => Object.assign(
  Readable.from(body === undefined ? [] : [Buffer.from(JSON.stringify(body))]),
  { method, headers: { "x-test-customer": String(customer), "content-type": "application/json" } },
) as unknown as IncomingMessage;
function capture() {
  const response = { setHeader: vi.fn(), writeHead: vi.fn(), end: vi.fn() };
  return {
    response: response as unknown as ServerResponse,
    result: () => ({
      status: response.writeHead.mock.calls[0]?.[0],
      payload: response.end.mock.calls[0]?.[0] && JSON.parse(response.end.mock.calls[0][0]),
    }),
  };
}
async function create(body: unknown, channel = "dtc", customer = 824) {
  const { response, result } = capture();
  const path = "/api/admin/recipes";
  await handleAdminRecipesApi(request("POST", customer, body), response, path,
    new URL("http://127.0.0.1" + path + "?view=published&scope=preview&channel=" + channel));
  return result();
}
async function read(sn: string, part: string, customer = 824, method = "GET") {
  const { response, result } = capture();
  await handleConsumerCards(request(method, customer), response,
    new URL("http://127.0.0.1/api/consumer/cards/" + sn + part));
  return result();
}

it("serves a saved draft in the consumer recipe route only for the signed-in brand", async () => {
  const rpc = vi.fn().mockResolvedValue({ data: [savedRecipe], error: null });
  mocks.customer.mockImplementation(async (req: IncomingMessage) => Number(req.headers["x-test-customer"]));
  mocks.db.mockReturnValue({ rpc });

  const preview = await create({ channel: "amazon", id: recipeId }, "amazon");
  expect(preview).toMatchObject({ status: 200, payload: { recipeId } });
  const sn = preview.payload.sn;
  expect(rpc).toHaveBeenCalledExactlyOnceWith("hommio_recipe_library", { p_customer: 824, p_channel: "amazon", p_admin: true });
  expect(await read(sn, "")).toMatchObject({ status: 200, payload: { sn, channel: "amazon", banners: [], products: [] } });
  expect(await read(sn, "/shopping")).toMatchObject({ status: 200, payload: { items: [], recipes: [savedRecipe] } });
  expect((await read(sn, "/shopping", 999)).status).toBe(404);
  expect((await read(sn, "/shopping", 824, "POST")).status).toBe(403);
  expect(rpc).toHaveBeenCalledTimes(1);
});

it("renders current unpublished edits, without saving, publishing or showing placeholder ingredients", async () => {
  mocks.customer.mockImplementation(async (req: IncomingMessage) => Number(req.headers["x-test-customer"]));
  mocks.db.mockClear();
  const preview = await create({
    channel: "dtc", title: "Unsaved bowl", imageUrl: "https://example.test/yogurt.webp",
    content: { description: "An unsaved description.", totalTime: "", servings: "2", ingredients: [
      { name: "", quantity: "", aliases: [], productId: "" },
      { name: "Yogurt", quantity: "0.5", unit: "Cup", aliases: [], productId: "", imageUrl: "https://example.test/ingredient.webp" },
    ], instructions: ["Stir thoroughly."] },
  });
  expect(preview.status).toBe(200);
  const shopping = await read(preview.payload.sn, "/shopping");
  expect(shopping).toMatchObject({ status: 200, payload: { recipes: [{
    id: preview.payload.recipeId, title: "Unsaved bowl", body: "An unsaved description.\n\n1. Stir thoroughly.",
    ingredients: [{ name: "Yogurt", amount: "½ Cup", imageUrl: "https://example.test/ingredient.webp" }],
  }] } });
  expect(shopping.payload.recipes[0].ingredients).toHaveLength(1);
  expect(mocks.db).not.toHaveBeenCalled();
});

it("shows uploaded ingredient photos in a saved DTC draft preview", async () => {
  const imageUrl = "https://example.test/uploads/yogurt.webp";
  const rpc = vi.fn().mockResolvedValue({ data: [{ ...savedRecipe,
    body: "hommio:recipe:v1\n" + JSON.stringify({ description: "", totalTime: "4", servings: "2", instructions: ["Stir."],
      ingredients: [{ name: "Yogurt", quantity: "2", unit: "Cup", note: "", aliases: [], imageUrl }],
    }),
    ingredients: [{ name: "Yogurt", amount: "2 Cups", aliases: [], hint: null,
      product: { id: "catalog-yogurt", title: "Yogurt", imageUrl: "https://example.test/catalog.webp", url: null, price: null } }],
  }], error: null });
  mocks.customer.mockImplementation(async (req: IncomingMessage) => Number(req.headers["x-test-customer"]));
  mocks.db.mockReturnValue({ rpc });

  const preview = await create({ channel: "dtc", id: recipeId });
  expect(preview.status).toBe(200);
  expect(await read(preview.payload.sn, "/shopping")).toMatchObject({ status: 200, payload: { recipes: [{
    ingredients: [{ name: "Yogurt", imageUrl }],
  }] } });
});

it("refreshes an existing preview without changing a second preview or another brand’s snapshot", async () => {
  const payload = { channel: "dtc", title: "Initial draft",
    content: { ingredients: [], instructions: [] } };
  const first = await create(payload);
  const second = await create({ ...payload, title: "Modal copy" });
  const update = { ...payload, title: "Edited draft", previewSn: first.payload.sn };
  const refreshed = await create(update);
  expect(refreshed.payload.sn).toBe(first.payload.sn);
  expect(await read(first.payload.sn, "/shopping")).toMatchObject({ payload: { recipes: [{ title: "Edited draft" }] } });
  expect(await read(second.payload.sn, "/shopping")).toMatchObject({ payload: { recipes: [{ title: "Modal copy" }] } });
  expect((await create(update, "dtc", 999)).status).toBe(404);
  expect((await create({ ...update, channel: "amazon" }, "amazon")).status).toBe(404);
  expect(await read(first.payload.sn, "/shopping")).toMatchObject({ payload: { recipes: [{ title: "Edited draft" }] } });
});
