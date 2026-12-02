import type { Channel } from "../hommio/brand-console.js";
import {
  addBrandRecipe,
  addListItem,
  brandView,
  type Workspace,
} from "./workflows.js";

export interface RecipeEntry {
  id: string;
  owner: "hommio" | "brand";
  title: string;
}

export interface PairingEntry {
  id: string;
  owner: "hommio" | "brand";
  ingredient: string;
  recipeId: string;
}

export interface RecipesView {
  channel: Channel;
  shoppingListEnabled: true;
  recipes: RecipeEntry[];
  pairings: PairingEntry[];
  products: { id: string; title: string }[];
}

export interface ListItemWrite {
  sn: string;
  items: string[];
  dimension: {
    key: "shopping_ingredient";
    sn: string;
    value: string;
    filterable: true;
  };
}

export function openRecipes(workspace: Workspace, channel: Channel): RecipesView {
  const view = brandView(workspace, channel);
  return {
    channel: view.channel,
    shoppingListEnabled: true,
    recipes: view.recipes.map((recipe) => ({
      id: recipe.id,
      owner: recipe.owner,
      title: recipe.title,
    })),
    pairings: workspace.pairings.map((pairing) => ({
      id: pairing.id,
      owner: pairing.owner,
      ingredient: pairing.ingredient,
      recipeId: pairing.recipeId,
    })),
    products: view.products.map((product) => ({ id: product.id, title: product.title })),
  };
}

export function saveBrandRecipe(
  workspace: Workspace,
  input: { title: string; mate: string; channel?: Channel },
): RecipesView {
  const title = input.title.trim();
  const mate = input.mate.trim();
  if (!title) throw new Error("Recipe title is required");
  if (!mate) throw new Error("Mate is required");
  addBrandRecipe(workspace, title);
  const recipe = workspace.recipes[workspace.recipes.length - 1];
  if (!recipe || recipe.owner !== "brand" || recipe.title !== title) {
    throw new Error("Brand recipe was not saved");
  }
  workspace.pairings.push({
    id: `pairing-${workspace.pairings.length + 1}`,
    owner: "brand",
    ingredient: mate,
    recipeId: recipe.id,
  });
  return openRecipes(workspace, input.channel ?? "dtc");
}

export function writeListItem(workspace: Workspace, sn: string, label: string): ListItemWrite {
  const serial = sn.trim();
  const item = label.trim();
  if (!serial) throw new Error("SN is required");
  if (!item) throw new Error("List item is required");
  addListItem(workspace, serial, item);
  const dimension = workspace.console.dimensions.find((entry) => entry.key === "shopping_ingredient");
  const value = workspace.facts[serial]?.shopping_ingredient;
  if (!dimension?.filterable || value !== item) {
    throw new Error("购物食材没有写入可筛选维度");
  }
  return {
    sn: serial,
    items: listForSn(workspace, serial),
    dimension: {
      key: "shopping_ingredient",
      sn: serial,
      value,
      filterable: true,
    },
  };
}

export function listForSn(workspace: Workspace, sn: string): string[] {
  return [...(workspace.lists[sn] ?? [])];
}
