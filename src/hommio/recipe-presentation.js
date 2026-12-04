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

const productSearchKey = value => ingredientKey(value ?? "").normalize("NFD").replace(/\p{M}/gu, "")
  .replace(/[^\p{L}\p{N}]+/gu, " ").trim();

function oneTypo(term, word) {
  if (term.length < 4 || Math.abs(term.length - word.length) > 1) return false;
  const [shorter, longer] = term.length <= word.length ? [term, word] : [word, term];
  let index = 0;
  while (index < shorter.length && shorter[index] === longer[index]) index++;
  if (shorter.length < longer.length) return shorter.slice(index) === longer.slice(index + 1);
  return shorter.slice(index + 1) === longer.slice(index + 1) ||
    (shorter[index] === longer[index + 1] && shorter[index + 1] === longer[index] && shorter.slice(index + 2) === longer.slice(index + 2));
}

export function rankRecipeProducts(products, query) {
  const phrase = productSearchKey(query);
  if (!phrase) return products;
  const terms = phrase.split(" ");
  return products.flatMap(product => {
    const title = productSearchKey(product.name);
    const asin = productSearchKey(product.asin);
    if (title === phrase || asin === phrase) return [{ product, rank: 0 }];
    if (title.includes(phrase) || asin.startsWith(phrase)) return [{ product, rank: 1 }];
    const words = title.split(" ");
    const partial = term => words.some(word => word.includes(term));
    if (terms.every(partial)) return [{ product, rank: 2 }];
    return terms.every(term => partial(term) || words.some(word => oneTypo(term, word))) ? [{ product, rank: 3 }] : [];
  }).sort((first, second) => first.rank - second.rank).map(result => result.product);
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
