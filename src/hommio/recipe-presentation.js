export const recipeUnits = {
  Cup: "Cups", Tbsp: "Tbsp", Tsp: "Tsp", Oz: "Oz", Lb: "Lb",
  Gram: "Grams", Kg: "Kg", Ml: "Ml", L: "L", Piece: "Pieces",
  Bar: "Bars", Clove: "Cloves", Slice: "Slices", Pinch: "Pinches", Can: "Cans", Pack: "Packs",
};

const fractions = new Map([[0.125, "⅛"], [0.25, "¼"], [1 / 3, "⅓"], [0.375, "⅜"], [0.5, "½"],
  [0.625, "⅝"], [2 / 3, "⅔"], [0.75, "¾"], [0.875, "⅞"]]);

export function recipeAmount(quantity, unit) {
  if (!Number.isFinite(quantity) || quantity <= 0) return "";
  const whole = Math.floor(quantity);
  const fraction = [...fractions].find(([value]) => Math.abs(quantity - whole - value) < 1e-12)?.[1];
  const number = fraction ? (whole || "") + fraction : Number(quantity.toPrecision(15)).toString();
  const label = quantity > 1 && Object.hasOwn(recipeUnits, unit) ? recipeUnits[unit] : unit;
  return [number, label].filter(Boolean).join(" ");
}

/** @type {[RegExp, string][]} */
const actions = [
  [/\b(rins\w*|wash\w*)\b/i, "droplets"], [/\b(chop\w*|slic\w*|dic\w*|cut\w*)\b/i, "knife"],
  [/\b(mix\w*|stir\w*|whisk\w*|blend\w*)\b/i, "blend"], [/\bpour\w*\b/i, "glass-water"],
  [/\b(bak\w*|roast\w*)\b/i, "oven"], [/\b(simmer\w*|boil\w*)\b/i, "pot"],
  [/\bserv\w*\b/i, "utensils"], [/\bspread\w*\b/i, "paintbrush"],
];

export function recipeStepIcon(description) {
  return actions.map(([pattern, icon]) => ({ index: description.search(pattern), icon }))
    .filter(({ index }) => index >= 0).sort((a, b) => a.index - b.index)[0]?.icon || "pot";
}

export function ingredientKey(name) {
  return name.normalize("NFKC").trim().toLowerCase().replace(/\s+/g, " ");
}

/** @type {[RegExp, string][]} */
const ingredientAssets = [
  [/^(?:plain |unsweetened )?(?:greek )?yogurt$/, "greek-yogurt"], [/^(?:fresh |frozen )?raspberr(?:y|ies)$/, "raspberries"],
  [/^(?:fresh |frozen )?blueberr(?:y|ies)$/, "blueberries"], [/^bananas?$/, "banana"],
  [/^(?:rolled |old-fashioned )?oats$/, "rolled-oats"], [/^(?:whole )?milk$/, "milk"],
  [/^(?:creamy |crunchy )?peanut butter$/, "peanut-butter"], [/^(?:sliced )?bread$/, "bread"],
  [/^(?:(?:dark|milk) )?chocolate(?: bars?)?$/, "chocolate-bar-pieces"],
];

export function ingredientAsset(name) {
  return ingredientAssets.find(([pattern]) => pattern.test(ingredientKey(name)))?.[1] || "";
}
