import { describe, expect, it } from "vitest";
import { recipePublication } from "../../src/repositories/hommio-recipes.repo.js";

describe("recipe publication validation", () => {
  it("rejects malformed ingredient rows before reaching the database", () => {
    expect(() => recipePublication({
      title: "Oats", body: "Stir", enabled: false, ingredients: [[]],
    })).toThrow("Invalid ingredient");
  });

  it("rejects a pairing message without an associated product", () => {
    expect(() => recipePublication({
      title: "Oats", body: "Stir", enabled: true,
      ingredients: [{ name: "Oats", aliases: [], hint: "Try this" }],
    })).toThrow("Choose a product before adding a pairing message");
  });
});
