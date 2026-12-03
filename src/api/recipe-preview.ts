import { randomUUID } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { Channel } from "../hommio/brand-console.js";
import { listCampaignProducts } from "../repositories/hommio-brand.repo.js";
import { readRecipeContent, recipePublication, type RecipeView } from "../repositories/hommio-recipes.repo.js";
import { cardMediaUrl } from "./card-outbound.js";
import { errorJson, json } from "./http.js";
import { getRequestCustomerId } from "./tenant-context.js";

const previewPrefix = "PREVIEW-RECIPE-";
const previewLifetime = 5 * 60 * 1000;
const previewLimit = 128;
const previews = new Map<string, {
  customerId: number;
  channel: Channel;
  brand: string;
  recipe: RecipeView;
  expiresAt: number;
}>();

export async function editedRecipePreview(body: Record<string, unknown>, customerId: number, channel: Channel): Promise<RecipeView> {
  const publication = recipePublication({ ...body, id: null, enabled: false });
  const products = publication.p_ingredients.some(row => row.productId)
    ? await listCampaignProducts(customerId, channel, true) : [];
  const view = readRecipeContent({
    id: "draft", title: publication.p_title || "Untitled recipe", body: publication.p_body,
    imageUrl: publication.p_image_url, enabled: true,
    ingredients: publication.p_ingredients.map(row => {
      const product = products.find(candidate => candidate.id === row.productId);
      return { name: row.name, amount: row.amount, aliases: row.aliases, hint: row.hint,
        product: product ? { id: product.id, title: product.title, imageUrl: "image_url" in product && typeof product.image_url === "string" ? product.image_url : null, price: null, url: null } : null };
    }),
  }, true);
  return { ...view, enabled: false, ingredients: view.ingredients.filter((_, index) => view.content?.ingredients[index]?.name) };
}

export function createRecipePreview(customerId: number, channel: Channel, brand: string, recipe: RecipeView, previewSn = "") {
  const now = Date.now();
  for (const [sn, entry] of previews) if (entry.expiresAt <= now) previews.delete(sn);
  const existing = previews.get(previewSn);
  if (existing && (existing.customerId !== customerId || existing.channel !== channel)) return null;
  if (!existing && previews.size >= previewLimit) previews.delete(previews.keys().next().value!);
  const sn = existing ? previewSn : previewPrefix + randomUUID().toUpperCase();
  const { content: _admin, imageUrl, ingredients, ...view } = recipe;
  previews.set(sn, {
    customerId, channel, brand, expiresAt: now + previewLifetime,
    recipe: { ...view, title: view.title || "Untitled recipe", imageUrl: cardMediaUrl(imageUrl),
      ingredients: ingredients.map(({ product, ...ingredient }) => ({ ...ingredient,
        ...(ingredient.imageUrl && { imageUrl: cardMediaUrl(ingredient.imageUrl) }),
        product: product && { ...product, imageUrl: cardMediaUrl(product.imageUrl), url: null },
      })),
    },
  });
  return { sn, recipeId: view.id };
}

export async function serveRecipePreview(req: IncomingMessage, res: ServerResponse, sn: string, action: string) {
  if (!sn.startsWith(previewPrefix)) return false;
  const entry = previews.get(sn);
  const customerId = entry && entry.expiresAt > Date.now()
    ? await getRequestCustomerId(req, res).catch(() => null) : null;
  if (!entry || customerId !== entry.customerId) {
    errorJson(res, 404, "This recipe preview has expired or is unavailable.");
  } else if (action === "events" && req.method === "POST") {
    res.statusCode = 204;
    res.end();
  } else if (req.method !== "GET") {
    errorJson(res, 403, "Recipe previews do not change shopping lists.");
  } else if (action === "home") {
    json(res, 200, { sn, channel: entry.channel, brand: entry.brand, banners: [], products: [] });
  } else if (action === "shopping") {
    json(res, 200, { items: [], recipes: [entry.recipe], recommendations: [] });
  } else {
    errorJson(res, 404, "This preview only shows the recipe.");
  }
  return true;
}
