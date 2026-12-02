import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  listForSn,
  openRecipes,
  saveBrandRecipe,
  writeListItem,
} from "../../src/brand-console/admin-recipes.js";
import { brandView, createWorkspace } from "../../src/brand-console/workflows.js";

const page = readFileSync(new URL("../../src/dashboard/components/brand-recipes.jsx", import.meta.url), "utf8");

describe("Admin recipes", () => {
  it("opens shopping recipes with the Hommio default and shopping list always on", () => {
    const workspace = createWorkspace();
    const screen = openRecipes(workspace, "dtc");

    expect(screen.shoppingListEnabled).toBe(true);
    expect(screen.recipes).toEqual(
      expect.arrayContaining([expect.objectContaining({ owner: "hommio", title: "Yogurt bowl" })]),
    );
    expect(brandView(workspace, "dtc").recipes.map((item) => item.title)).toContain("Yogurt bowl");

    Object.assign(workspace, { shoppingListEnabled: false });
    expect(openRecipes(workspace, "amazon").shoppingListEnabled).toBe(true);

    expect(page).toContain("window.BrandRecipesPage = BrandRecipesPage");
    expect(page).toContain('data-shopping-list-enabled="true"');
    expect(page).not.toMatch(/shoppingListEnabled\s*[:=]\s*false/);
    expect(page).not.toMatch(/\bdisable\b/i);
    expect(page).not.toMatch(/\bturn off\b/i);
    expect(page).not.toMatch(/\bclose\b/i);
    expect(page).not.toMatch(/role="switch"/);
    expect(page).not.toMatch(/type="checkbox"/);
  });

  it("saves a brand recipe and Mate while the Hommio default stays", () => {
    const workspace = createWorkspace();
    const saved = saveBrandRecipe(workspace, {
      channel: "dtc",
      title: "Strawberry bar bowl",
      mate: "Strawberry bar",
    });
    const brandRecipe = saved.recipes.find((item) => item.owner === "brand");

    expect(brandRecipe).toMatchObject({ owner: "brand", title: "Strawberry bar bowl" });
    expect(saved.pairings).toEqual([
      expect.objectContaining({
        owner: "brand",
        ingredient: "Strawberry bar",
        recipeId: brandRecipe?.id,
      }),
    ]);
    expect(saved.recipes.some((item) => item.owner === "hommio" && item.title === "Yogurt bowl")).toBe(true);
    expect(saved.shoppingListEnabled).toBe(true);
    expect(workspace.recipes.filter((item) => item.owner === "hommio").map((item) => item.title)).toContain("Yogurt bowl");

    expect(page).toContain("data-recipe-title");
    expect(page).toContain("data-recipe-mate");
    expect(page).toContain("Save recipe");
    expect(page).toContain("/api/admin/recipes");
    expect(page).toContain("brand-list-card");
    expect(page).toContain("brand-list-card-facts");
    expect(page).toContain("data-add-recipe");
    expect(page).toContain("data-recipe-compose");
    expect(page).toContain("Hommio defaults");
    expect(page).toContain("Your recipes");
    expect(page).toContain("Mate product");
    expect(page).toContain("Shopping list is always on");
  });

  it("writes yogurt on SN-A1 only and records the shopping ingredient dimension", () => {
    const workspace = createWorkspace();
    const written = writeListItem(workspace, "SN-A1", "yogurt");

    expect(written.sn).toBe("SN-A1");
    expect(written.items).toEqual(["yogurt"]);
    expect(written.dimension).toEqual({
      key: "shopping_ingredient",
      sn: "SN-A1",
      value: "yogurt",
      filterable: true,
    });
    expect(listForSn(workspace, "SN-A1")).toEqual(["yogurt"]);
    expect(listForSn(workspace, "SN-A2")).toEqual([]);
    expect(workspace.lists["SN-A2"]).toBeUndefined();
    expect(workspace.facts["SN-A1"]?.shopping_ingredient).toBe("yogurt");
    expect(workspace.facts["SN-A2"]?.shopping_ingredient).toBeUndefined();
    expect(page).not.toContain("data-list-sn");
  });
});
