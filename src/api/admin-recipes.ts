import type { IncomingMessage, ServerResponse } from "node:http";
import { openRecipes, saveBrandRecipe } from "../brand-console/admin-recipes.js";
import { getSupabase } from "../clients/supabase.client.js";
import { isUuid, listActiveCatalogProducts, listCampaignProducts } from "../repositories/hommio-brand.repo.js";
import { recipeLibrary, recipePublication } from "../repositories/hommio-recipes.repo.js";
import { findIngredientImage, maxRecipeImageBytes, suggestRecipeDescription, uploadRecipeCover, uploadRecipeIngredientImage } from "../services/recipe-media.service.js";
import { cardMediaUrl } from "./card-outbound.js";
import { createRecipePreview, editedRecipePreview } from "./recipe-preview.js";
import type { Channel } from "../hommio/brand-console.js";
import { AuthError } from "../lib/auth/errors.js";
import { isReadonlyWorkspaceRequest } from "../lib/auth/getCurrentCustomer.js";
import { loadRecipes, loadProducts, freshWorkspace, persistRecipe } from "./brand-store.js";
import { errorJson, json, readJsonBody, toErrorMessage } from "./http.js";
import { assertRequestCanWriteConfig, getRequestCustomerId } from "./tenant-context.js";
import { consumerOrigin } from "./registered-card.js";

function channelOf(value: unknown): Channel {
  return value === "amazon" ? "amazon" : "dtc";
}

export async function handleAdminRecipesApi(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string,
  url: URL,
): Promise<boolean> {
  if (pathname !== "/api/admin/recipes") return false;

  let customerId = 0;
  try {
    customerId = await getRequestCustomerId(req, res);
  } catch (error) {
    const status = error instanceof AuthError ? error.statusCode : 401;
    errorJson(res, status, toErrorMessage(error, "Unauthorized"));
    return true;
  }

  try {
    if (url.searchParams.get("view") === "published") {
      const channel = url.searchParams.get("channel") ?? "dtc";
      if (channel !== "dtc" && channel !== "amazon") {
        errorJson(res, 400, "Choose a valid sales channel");
        return true;
      }
      res.setHeader("Cache-Control", "private, no-store");
      if (req.method === "GET") {
        const scope = url.searchParams.get("scope");
        if (scope === "products") {
          const products = await listActiveCatalogProducts(customerId, channel);
          json(res, 200, { products: products.map(({ id, title, asin, image_url }) => ({ id, title, asin, image_url })) });
          return true;
        }
        if (scope === "list" || scope === "detail") {
          const recipes = await recipeLibrary(customerId, channel, true) ?? [];
          if (scope === "detail") {
            const recipe = recipes.find(row => row.id === url.searchParams.get("id"));
            if (recipe) json(res, 200, { recipe });
            else errorJson(res, 404, "Recipe is unavailable on this channel.");
          } else {
            json(res, 200, { recipes: recipes.map(({ id, title, imageUrl, enabled, thumbnailUrl, updatedAt, servings, totalTime }) =>
              ({ id, title, imageUrl, enabled, thumbnailUrl, updatedAt, servings, totalTime })) });
          }
          return true;
        }
        const [recipes, products] = await Promise.all([
          recipeLibrary(customerId, channel, true),
          listCampaignProducts(customerId, channel),
        ]);
        json(res, 200, { recipes, products });
        return true;
      }
      if (req.method !== "POST") {
        errorJson(res, 405, "Method not allowed");
        return true;
      }
      if (url.searchParams.get("scope") === "preview") {
        const body = await readJsonBody<Record<string, unknown>>(req, 128 * 1024);
        if (!body || body.channel !== channel) throw new Error("Choose the recipe’s sales channel");
        const recipe = body.content ? await editedRecipePreview(body, customerId, channel)
          : (await recipeLibrary(customerId, channel, true))?.find(row => row.id === body.id);
        if (!recipe) {
          errorJson(res, 404, "Recipe is unavailable on this channel.");
          return true;
        }
        const preview = createRecipePreview(customerId, channel,
          typeof body.brand === "string" ? body.brand.slice(0, 100) || "Brand" : "Brand", recipe,
          typeof body.previewSn === "string" && body.content ? body.previewSn.toUpperCase() : undefined);
        let origin: string | undefined;
        try { origin = consumerOrigin(); } catch { /* The preview host handles configuration errors. */ }
        if (preview) json(res, 200, { ...preview, origin });
        else errorJson(res, 404, "Recipe preview is unavailable on this channel.");
        return true;
      }
      await assertRequestCanWriteConfig(req, res);
      const asset = url.searchParams.get("asset");
      const upload = asset === "cover" ? uploadRecipeCover : asset === "ingredient" ? uploadRecipeIngredientImage : null;
      const body = await readJsonBody<Record<string, unknown>>(req, upload ? Math.ceil(maxRecipeImageBytes / 3) * 4 + 4096 : 128 * 1024);
      if (!body || typeof body !== "object" || Array.isArray(body) || body.channel !== channel)
        throw new Error("The recipe must be saved on the channel selected in the editor");
      if (upload) {
        json(res, 200, await upload(body.image, customerId));
        return true;
      }
      if (body.action === "ingredient-image" || body.action === "description") {
        const result = body.action === "ingredient-image" ? await findIngredientImage(body.name) : await suggestRecipeDescription(body);
        json(res, 200, result);
        return true;
      }
      const receiptOnly = url.searchParams.get("response") === "receipt";
      if (body.action === "unpublish") {
        if (typeof body.id !== "string" || !isUuid(body.id)) throw new Error("Invalid recipe");
        const { data, error } = await getSupabase().from("hommio_recipe_channel")
          .update({ enabled: false }).eq("customer_id", customerId)
          .eq("channel", channel).eq("recipe_id", body.id).select("recipe_id").maybeSingle();
        if (error) throw error;
        if (!data) {
          errorJson(res, 404, "Recipe is unavailable on this channel");
          return true;
        }
        json(res, 200, { id: data.recipe_id });
        return true;
      }
      const publication = recipePublication(body);
      if (publication.p_image_url && !cardMediaUrl(publication.p_image_url))
        throw new Error("Enter an HTTPS cover image URL or a supported /media/ asset");
      const selectedProducts = [...new Set(publication.p_ingredients.flatMap(row => row.productId ? [row.productId] : []))];
      if (selectedProducts.length) {
        const products = await listActiveCatalogProducts(customerId, channel, selectedProducts);
        const eligible = new Set(products.map(product => product.id));
        if (selectedProducts.some(productId => !eligible.has(productId)))
          throw new Error("Choose an available product on this brand and channel");
      }
      const { data: id, error } = await getSupabase().rpc("hommio_save_recipe_publication", {
        ...publication, p_customer: customerId, p_channel: channel,
      });
      if (error?.code === "23503") throw new Error("Choose an available product on this brand and channel");
      if (error) throw error;
      if (receiptOnly) {
        json(res, 200, { id });
        return true;
      }
      const [recipes, products] = await Promise.all([
        recipeLibrary(customerId, channel, true),
        listCampaignProducts(customerId, channel),
      ]);
      json(res, 200, { recipes, products });
      return true;
    }
    if (isReadonlyWorkspaceRequest(req)) {
      errorJson(res, 403, "This account is read-only");
      return true;
    }
    const workspace = await freshWorkspace(customerId, loadRecipes, loadProducts);
    if (req.method === "GET") {
      json(res, 200, openRecipes(workspace, channelOf(url.searchParams.get("channel"))));
      return true;
    }
    if (req.method === "POST") {
      const body = await readJsonBody<Record<string, unknown>>(req);
      if (body.action !== "add-recipe") {
        errorJson(res, 400, "Unknown action");
        return true;
      }
      const title = String(body.title ?? "");
      const mate = String(body.mate ?? "");
      const view = saveBrandRecipe(workspace, {
        title,
        mate,
        channel: channelOf(body.channel),
      });
      await persistRecipe(customerId, workspace, title.trim(), mate.trim());
      json(res, 200, view);
      return true;
    }
    errorJson(res, 405, "Method not allowed");
    return true;
  } catch (error) {
    if (error && typeof error === "object" && "code" in error &&
        ["PGRST202", "PGRST205", "42883", "42P01"].includes(String(error.code))) {
      errorJson(res, 503, "Recipe publishing is unavailable on this deployment. Contact your Brand Hub administrator.");
      return true;
    }
    errorJson(res, error instanceof AuthError ? error.statusCode : 400, toErrorMessage(error, "Request failed"));
    return true;
  }
}
