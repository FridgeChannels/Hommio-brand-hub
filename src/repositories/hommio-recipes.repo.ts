import { getSupabase } from "../clients/supabase.client.js";
import type { Channel } from "../hommio/brand-console.js";

export interface PublishedRecipe {
  id: string;
  title: string;
  body: string;
  imageUrl: string | null;
  enabled: boolean;
  ingredients: {
    name: string;
    amount: string;
    aliases: string[];
    hint: string | null;
    product: { id: string; title: string; imageUrl: string | null; price: string | null; url: string | null } | null;
  }[];
}

export async function recipeLibrary(customerId: number, channel: Channel, admin: boolean) {
  const { data, error } = await getSupabase().rpc("hommio_recipe_library", {
    p_customer: customerId, p_channel: channel, p_admin: admin,
  });
  // The household list remains usable while the recipe migration rolls out.
  if (!admin && error?.code === "PGRST202") return null;
  if (error) throw error;
  return (data ?? []) as PublishedRecipe[];
}

const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

function recipeText(value: unknown, name: string, max: number, required = false) {
  const text = typeof value === "string" ? value.trim() : "";
  if ((required && !text) || text.length > max) throw new Error("Check " + name);
  return text;
}

export function recipePublication(body: Record<string, unknown>) {
  if (body.id != null && (typeof body.id !== "string" || !uuid.test(body.id))) throw new Error("Invalid recipe");
  if (typeof body.enabled !== "boolean") throw new Error("Choose a publication status");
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
