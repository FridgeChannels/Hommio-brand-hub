import { getSupabase } from "../clients/supabase.client.js";
import { ingredientAsset, recipeAmount, recipeStepIcon } from "../hommio/recipe-presentation.js";
import type { Channel } from "../hommio/brand-console.js";

export interface PublishedRecipe {
  id: string;
  title: string;
  body: string;
  imageUrl: string | null;
  enabled: boolean;
  ingredients: {
    quantity?: number;
    unit?: string;
    note?: string;
    imageUrl?: string | null;
    name: string;
    amount: string;
    aliases: string[];
    hint: string | null;
    product: { id: string; title: string; imageUrl: string | null; price: string | null; url: string | null } | null;
  }[];
}

interface EditableIngredient {
  name: string;
  quantity: string;
  unit: string;
  note: string;
  aliases: string[];
  productId: string | null;
  hint: string;
  imageUrl: string | null;
  product?: PublishedRecipe["ingredients"][number]["product"];
  legacyAmount?: string;
}

interface RecipeContent {
  description: string;
  totalTime: string;
  servings: string;
  thumbnailUrl: string | null;
  ingredients: EditableIngredient[];
  instructions: string[];
  updatedAt?: string;
}

export interface RecipeView extends PublishedRecipe {
  content?: RecipeContent;
  servings?: number | null;
  totalTime?: number | null;
  instructions?: { description: string; icon: string }[];
  description?: string;
  thumbnailUrl?: string | null;
  updatedAt?: string;
}

const contentPrefix = "hommio:recipe:v1\n";

function storedContent(body: string): RecipeContent | null {
  if (!body.startsWith(contentPrefix)) return null;
  try {
    const content = JSON.parse(body.slice(contentPrefix.length)) as RecipeContent;
    const ingredientsAreValid = Array.isArray(content?.ingredients) && content.ingredients.every(row =>
      typeof row?.name === "string" && typeof row.quantity === "string" && typeof row.unit === "string"
      && typeof row.note === "string" && Array.isArray(row.aliases));
    const instructionsAreValid = Array.isArray(content?.instructions)
      && content.instructions.every(step => typeof step === "string");
    return ingredientsAreValid && instructionsAreValid ? content : null;
  } catch {
    return null;
  }
}

export function readRecipeContent(recipe: PublishedRecipe, admin: boolean): RecipeView {
  const content = storedContent(recipe.body);
  if (!content) return recipe;
  const instructions = content.instructions.filter(Boolean).map(description => ({ description, icon: recipeStepIcon(description) }));
  const body = [content.description, ...instructions.map((step, index) => (index + 1) + ". " + step.description)]
    .filter(Boolean).join("\n\n");
  const ingredients = recipe.enabled || admin ? recipe.ingredients.flatMap((row, index) => {
    const ingredient = content.ingredients[index];
    if (!recipe.enabled && !ingredient?.name) return [];
    if (!ingredient) return [row];
    const asset = ingredientAsset(ingredient.name);
    return [{ ...row, quantity: Number(ingredient.quantity), unit: ingredient.unit, note: ingredient.note,
      imageUrl: ingredient.imageUrl || row.product?.imageUrl || (asset ? "/media/recipes/cutouts/" + asset + ".webp" : null) }];
  }) : [];
  return { ...recipe, body, ingredients, servings: Number(content.servings) || null, totalTime: Number(content.totalTime) || null,
    instructions, description: content.description, thumbnailUrl: content.thumbnailUrl, updatedAt: content.updatedAt,
    ...(admin ? { content: { ...content, ingredients: content.ingredients.map((row, index) => ({
      ...row, product: recipe.ingredients[index]?.product ?? null,
    })) } } : {}) };
}

export async function recipeLibrary(customerId: number, channel: Channel, admin: boolean) {
  const { data, error } = await getSupabase().rpc("hommio_recipe_library", {
    p_customer: customerId, p_channel: channel, p_admin: admin,
  });
  // The household list remains usable while the recipe migration rolls out.
  if (!admin && error?.code === "PGRST202") return null;
  if (error) throw error;
  return ((data ?? []) as PublishedRecipe[]).filter(recipe => admin || recipe.enabled).map(recipe => readRecipeContent(recipe, admin));
}

const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

function recipeText(value: unknown, name: string, max: number, required = false) {
  const text = typeof value === "string" ? value.trim() : "";
  if ((required && !text) || text.length > max) throw new Error("Check " + name);
  return text;
}

const draftIngredient = { name: "Hommio draft placeholder", amount: "", aliases: [], productId: null, hint: "" };

function recipeMedia(value: unknown, label: string) {
  const url = recipeText(value, label, 1500);
  if (!url) return null;
  if (/^\/media\/(?:[a-z0-9_-]+\/)*[a-z0-9_-]+\.(?:webp|png|jpe?g|avif)$/i.test(url)) return url;
  try {
    const source = new URL(url);
    if (source.protocol === "https:" && !source.username && !source.password && !source.port) return source.href;
  } catch { /* Report the field name below. */ }
  throw new Error("Check " + label);
}

function structuredPublication(body: Record<string, unknown>, value: object, enabled: boolean) {
  const content = value as Record<string, unknown>;
  const title = recipeText(body.title, "recipe name", 80, enabled);
  const image = recipeMedia(body.imageUrl, "recipe image");
  if (enabled && !image) throw new Error("Upload a recipe image");
  const totalTime = recipeText(content.totalTime, "total time", 20, enabled);
  const servings = recipeText(content.servings, "servings", 20, enabled);
  if (enabled && (!Number.isFinite(Number(totalTime)) || Number(totalTime) < 1)) throw new Error("Check total time");
  if (enabled && (!Number.isSafeInteger(Number(servings)) || Number(servings) < 1)) throw new Error("Check servings");
  if (!Array.isArray(content.ingredients) || content.ingredients.length > 30 || (enabled && !content.ingredients.length))
    throw new Error("Enter at least one ingredient, up to 30");
  const ingredients = content.ingredients.map((line: unknown): EditableIngredient => {
    if (!line || typeof line !== "object" || Array.isArray(line)) throw new Error("Invalid ingredient");
    const row = line as Record<string, unknown>;
    const productId = recipeText(row.productId, "linked product", 36) || null;
    if (productId && !uuid.test(productId)) throw new Error("Invalid linked product");
    const quantity = recipeText(row.quantity, "ingredient quantity", 40, enabled);
    if (enabled && (!Number.isFinite(Number(quantity)) || Number(quantity) <= 0)) throw new Error("Check ingredient quantity");
    const aliases = row.aliases ?? [];
    if (!Array.isArray(aliases) || aliases.length > 12) throw new Error("Enter up to 12 aliases");
    const hint = recipeText(row.hint, "pairing message", 250);
    if (hint && !productId) throw new Error("Choose a product before adding a pairing message");
    return {
      name: recipeText(row.name, "ingredient name", 160, enabled), quantity,
      unit: recipeText(row.unit, "ingredient unit", 50, enabled), note: recipeText(row.note, "preparation note", 160),
      aliases: aliases.map(alias => recipeText(alias, "ingredient alias", 160, true)), productId, hint,
      imageUrl: recipeMedia(row.imageUrl, "ingredient image"),
      ...(!enabled && { legacyAmount: recipeText(row.legacyAmount, "ingredient amount", 80) }),
    };
  });
  if (!Array.isArray(content.instructions) || (enabled && !content.instructions.length)) throw new Error("Add a cooking step");
  const instructions = content.instructions.map(line => recipeText(line, "step description", 500, enabled));
  const description = typeof content.description === "string" ? content.description : "";
  if (Array.from(description).length > 250) throw new Error("Check description");
  const data: RecipeContent = {
    description: description.trim(), totalTime, servings, ingredients, instructions,
    thumbnailUrl: image ? recipeMedia(content.thumbnailUrl, "recipe thumbnail") : null, updatedAt: new Date().toISOString(),
  };
  const stored = ingredients.map(row => ({
    name: row.name || draftIngredient.name, amount: recipeAmount(Number(row.quantity), row.unit) || row.legacyAmount || "",
    aliases: row.aliases, productId: row.productId, hint: row.hint,
  }));
  return { p_recipe: body.id ?? null, p_title: title, p_body: contentPrefix + JSON.stringify(data), p_image_url: image,
    p_enabled: enabled, p_ingredients: stored.length ? stored : [draftIngredient] };
}

export function recipePublication(body: Record<string, unknown>) {
  if (body.id != null && (typeof body.id !== "string" || !uuid.test(body.id))) throw new Error("Invalid recipe");
  if (typeof body.enabled !== "boolean") throw new Error("Choose a publication status");
  if (body.content && typeof body.content === "object" && !Array.isArray(body.content))
    return structuredPublication(body, body.content, body.enabled);
  if (!Array.isArray(body.ingredients) || body.ingredients.length < 1 || body.ingredients.length > 30)
    throw new Error("Enter at least one ingredient, up to 30");
  const ingredients = body.ingredients.map((line) => {
    if (!line || typeof line !== "object" || Array.isArray(line)) throw new Error("Invalid ingredient");
    const productId = line.productId === "" ? null : line.productId ?? null;
    if (productId !== null && (typeof productId !== "string" || !uuid.test(productId))) throw new Error("Invalid Mate product");
    if (!Array.isArray(line.aliases) || line.aliases.length > 12) throw new Error("Enter up to 12 aliases");
    const hint = recipeText(line.hint, "pairing message", 250);
    if (hint && !productId) throw new Error("Choose a product before adding a pairing message");
    return {
      name: recipeText(line.name, "ingredient name", 160, true),
      amount: recipeText(line.amount, "ingredient amount", 80),
      aliases: line.aliases.map((alias: unknown) => recipeText(alias, "ingredient alias", 160, true)),
      productId,
      hint,
    };
  });
  return {
    p_recipe: body.id ?? null,
    p_title: recipeText(body.title, "recipe title", 160, true),
    p_body: recipeText(body.body, "instructions", 5000, true),
    p_image_url: recipeText(body.imageUrl, "cover image URL", 1500) || null,
    p_enabled: body.enabled,
    p_ingredients: ingredients,
  };
}
