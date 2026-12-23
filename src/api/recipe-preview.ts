import { readBrandDisplayName } from "../repositories/brand-identity.repo.js";
import { randomUUID } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { Channel } from "../hommio/brand-console.js";
import type { RecipeView } from "../repositories/hommio-recipes.repo.js";
import { cardMediaUrl } from "./card-outbound.js";
import { errorJson, json } from "./http.js";
import { getRequestCustomerId } from "./tenant-context.js";

const previewPrefix = "PREVIEW-RECIPE-";
const previewLifetime = 5 * 60 * 1000;
const previewLimit = 128;
const previews = new Map<string, {
  customerId: number;
  channel: Channel;
  recipe: RecipeView;
  expiresAt: number;
}>();

export function recipePreviewView(recipe: RecipeView): RecipeView {
  const { content: _admin, imageUrl, ingredients, ...view } = recipe;
  // The consumer hides disabled recipes. This flag belongs to the preview copy.
  return { ...view, enabled: true, title: view.title || "Untitled recipe", imageUrl: cardMediaUrl(imageUrl),
    ingredients: ingredients.map(({ product, ...ingredient }) => ({ ...ingredient,
      ...(ingredient.imageUrl && { imageUrl: cardMediaUrl(ingredient.imageUrl) }),
      product: product && { ...product, imageUrl: cardMediaUrl(product.imageUrl), url: null },
    })),
  };
}

export function createRecipePreview(customerId: number, channel: Channel, recipe: RecipeView) {
  const now = Date.now();
  for (const [sn, entry] of previews) if (entry.expiresAt <= now) previews.delete(sn);
  if (previews.size >= previewLimit) previews.delete(previews.keys().next().value!);
  const sn = previewPrefix + randomUUID().toUpperCase();
  previews.set(sn, {
    customerId, channel, expiresAt: now + previewLifetime,
    recipe: recipePreviewView(recipe),
  });
  return { sn, recipeId: recipe.id };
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
    json(res, 200, { sn, channel: entry.channel, brand: await readBrandDisplayName(entry.customerId), banners: [], products: [] });
  } else if (action === "shopping") {
    json(res, 200, { sn, channel: entry.channel, brand: await readBrandDisplayName(entry.customerId), items: [], recipes: [entry.recipe], recommendations: [] });
  } else {
    errorJson(res, 404, "This preview only shows the recipe.");
  }
  return true;
}
