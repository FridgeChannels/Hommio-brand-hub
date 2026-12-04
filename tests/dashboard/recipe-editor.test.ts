import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { recipePublication, readRecipeContent } from "../../src/repositories/hommio-recipes.repo.js";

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
