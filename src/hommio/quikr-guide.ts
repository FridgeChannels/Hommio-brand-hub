import type { Channel } from "./brand-console.js";
import type { QuikrDocumentEntry } from "./quikr-model.js";

export interface GuideEntry extends QuikrDocumentEntry { details: string[]; keywords?: string[] }
type Choice = QuikrDocumentEntry & { evidence?: string };
const oneLine = (s: string) => s.replace(/\s+/gu, " ").trim();
const norm = (s: string) => oneLine(s.normalize("NFKC").toLowerCase().replace(/[’‘]/g, "'"));
const services: Record<string, string> = {
  subscription: "Manage a subscription, cancel, pause or change recurring deliveries on the brand's site.",
  tracking: "Look up an order, track a shipment or check delivery status on the brand's site.",
  products: "Browse all products in this card’s catalog.",
  coupons: "Open this card’s coupon wallet to see available coupons and discounts.",
  support: "Contact the brand for order help, returns and refunds.",
};

export function renderGuide(channel: Channel, entries: GuideEntry[]) {
  const lines = [`# Quikr · ${channel.toUpperCase()}`];
  for (const entry of entries) {
    lines.push("", "## " + oneLine(entry.title), "Entry: " + encodeURIComponent(entry.id));
    const service = entry.id.startsWith("shortcut:") ? services[entry.id.slice(9)] : "";
    for (const line of new Set([...entry.details, service].filter(Boolean))) lines.push("- " + oneLine(line!));
    if (entry.id.startsWith("link:")) {
      for (const keyword of entry.keywords ?? []) lines.push("Match phrase: " + oneLine(keyword));
    }
    if (entry.url) lines.push("Destination: " + oneLine(entry.url));
  }
  return lines.join("\n");
}

function response(results: Choice[], explanation: string) {
  return { results, result: results[0] ?? null, found: results.length > 0, explanation, autoNavigate: false, cancelApiCalled: false };
}
const noMatch = () => response([], "I couldn’t find that in this brand’s guide.");
const stop = new Set(("a an the do does did can could would will you your i me my we our any some have has had with of and is are there that these those which what where for show find looking look want like please tell about one ones comes come in on it to at this brand mosh products product bars bar options option flavors flavor how much many contains contain made from give available get list than as each per grams gram g got do they offer offers").split(" "));
const words: Record<string,string> = { ten:"10", eleven:"11", twelve:"12", thirteen:"13", fourteen:"14", fifteen:"15", twenty:"20", five:"5", two:"2", one:"1", zero:"0" };
const aliases: Record<string,string> = { flavours:"flavor", flavour:"flavor", chocolateflavored:"chocolate", cacao:"cocoa", peanuts:"peanut", shipping:"shipment", packages:"package", chocolatey:"chocolate", chocolaty:"chocolate", berries:"berry", blueberries:"blueberry", nuts:"nut", almonds:"almond", packs:"pack", promos:"campaign", promotions:"campaign", events:"campaign" };
const phraseFillers = new Set("a an the i me my we our you your please how do can could would will to want like help".split(" "));
const phrasePrefix = "Match phrase: ";

function phraseKey(text: string) {
  const phrase = norm(text).replace(/\bi'd\b/g, "i")
    .replace(/^(?:请问|请帮我|请|我想要?|帮我|能不能|可以)+/u, "")
    .replace(/(?:可以吗|好吗|吗|谢谢)[。！？!?]*$/u, "");
  return (phrase.match(/[\p{L}\p{N}]+/gu) ?? []).filter(word => !phraseFillers.has(word)).join(" ");
}
const unsupportedQuery = (q: string) => !q || /\b(cure|treat|diagnose|arthritis|instead of|except|without|not|never|don't|avoid|allergic|allergy)\b|不要|治疗|过敏/.test(q);

function publishedPhrases(items: { entry: QuikrDocumentEntry; keywords: string[] }[], q: string) {
  const phrase = phraseKey(q);
  return items.filter(({entry, keywords}) => entry.id.startsWith("link:") && entry.url &&
    phrase && keywords.some(keyword => phraseKey(keyword) === phrase)).map(({entry}) => entry);
}

function actionResponse(actions: QuikrDocumentEntry[], observe?: ObserveQuikrRule, rule = "published_phrase") {
  observe?.(rule, "brand_action", actions.length === 1 ? "offer_destination" : "clarify");
  return response(actions, actions.length === 1
    ? "Continue on the brand’s site. You may need to sign in."
    : "More than one brand action matches. Choose the one you want.");
}

// The action probe accepts only exact configured phrases or titles. No generic
// service fallback, catalog search or model is involved.
export function searchPublishedActions(entries: GuideEntry[], text: string, observe?: ObserveQuikrRule) {
  const q = norm(text);
  if (unsupportedQuery(q)) return noMatch();
  const items = entries.flatMap(({id, source, title, url, keywords}) =>
    source === "link" && id.startsWith("link:") && url
      ? [{entry: {id, source, title, url}, keywords: keywords ?? []}] : []);
  const actions = publishedPhrases(items, q);
  if (actions.length) return actionResponse(actions, observe);
  const exact = items.filter(({entry}) => norm(entry.title) === q.replace(/[.!?]+$/, "")).map(({entry}) => entry);
  return exact.length ? actionResponse(exact, observe, "exact_title") : noMatch();
}
function tokens(s: string) {
  return (norm(s).match(/[\p{L}\p{N}]+/gu) ?? []).filter(x => !stop.has(x)).map(x => aliases[x] ?? x);
}

export function keepsSearchTerms(original: string, rewrite: string) {
  const proposed = new Set(tokens(rewrite));
  return tokens(original).filter(t => /^[a-z]+$/.test(t)).every(t => proposed.has(t));
}

const nutrientNames = { protein:"蛋白质|蛋白|proteins?", sugar:"糖分|糖|sugars?", fiber:"膳食纤维|纤维|fib(?:er|re)", fat:"脂肪|fats?", sodium:"钠|sodium" };
type Nutrient = keyof typeof nutrientNames;
const basisPattern = "(?:per|in (?:each|one)|in a)\\s+(?:a\\s+|one\\s+)?(100\\s*g(?:rams?)?|bar|serving)";
function measurements(lines: string[], nutrient: Nutrient, basis: string) {
  const values = new Set<number>();
  const name = "(?:" + nutrientNames[nutrient] + ")";
  const amount = "(\\d+(?:\\.\\d+)?)\\s*(mg|g(?:rams?)?)\\b";
  // Accept only explicit product measurements with a basis and an unambiguous amount.
  const formats = [
    new RegExp("^" + name + "\\s*[:=]?\\s*" + amount + "\\s*" + basisPattern + "[.!]?$", "i"),
    new RegExp("^" + amount + "\\s+(?:of\\s+)?" + name + "\\s+" + basisPattern + "[.!]?$", "i"),
  ];
  const labelled = new RegExp("^" + name + "\\s+" + basisPattern + "\\s*:\\s*" + amount + "$", "i");
  for (const line of lines) {
    // Normalize a nutrition-table label such as "Protein per bar: 20 g".
    const label = labelled.exec(line.trim());
    const text = label ? nutrient + ": " + label[2] + " " + label[3] + " per " + label[1] : line;
    for (const sentence of text.split(/(?:[.!;]\s+|\n)/)) {
      for (const format of formats) {
        const match = format.exec(sentence.trim());
        if (!match) continue;
        const per = match[3]!.replace(/\s/g,"").replace(/grams?$/, "g").toLowerCase();
        if (basis === "unit" ? per !== "bar" && per !== "serving" : per !== basis) continue;
        values.add(Number(match[1]) / (match[2]!.toLowerCase() === "mg" ? 1000 : 1));
      }
    }
  }
  return values.size === 1 ? [...values][0] : undefined;
}

export type ObserveQuikrRule = (rule: string, intent: string, action: string) => void;

function nutrition(query: string, items: {entry: QuikrDocumentEntry; lines: string[]}[], observe?: ObserveQuikrRule) {
  const kinds = (Object.keys(nutrientNames) as Nutrient[]).filter(key => new RegExp(nutrientNames[key], "i").test(query));
  if (!kinds.length) return null;
  if (kinds.length > 1) {
    observe?.("nutrition", "nutrition", "clarify");
    return response([], "Please ask about one nutrient at a time.");
  }
  const nutrient = kinds[0]!;
  const q = query.replace(/\b(?:ten|eleven|twelve|thirteen|fourteen|fifteen|twenty|five|two|one|zero)\b/g, n => words[n]!)
    .replace(/(\d+(?:\.\d+)?)\s*(?:克|公克)/g, "$1 g ").replace(/毫克/g, " mg ");
  const basisMatch = q.match(/(?:per|每)\s*(100\s*(?:g(?:rams?)?|克)|bar|条|份|serving)/i);
  const basis = basisMatch ? (/^100/.test(basisMatch[1]!) ? "100g" : /bar|条/.test(basisMatch[1]!) ? "bar" : "serving") : "unit";
  let rest = basisMatch ? q.replace(basisMatch[0], " ") : q;
  const amount = rest.match(/(\d+(?:\.\d+)?)\s*(mg|g(?:rams?)?)\b/);
  const operators: [RegExp,(a:number,b:number)=>boolean][] = [
    [/at least|no less than|or more|不少于|不低于|至少|>=|≥/, (a,b) => a >= b],
    [/at most|no more than|up to|or less|至多|不超过|最多|<=|≤/, (a,b) => a <= b],
    [/more than|greater than|higher than|above|over|超过|高于|大于|>/, (a,b) => a > b],
    [/less than|fewer than|lower than|below|under|低于|小于|少于|</, (a,b) => a < b],
    [/exactly|正好|等于|=/, (a,b) => a === b],
  ];
  const op = operators.find(([pattern]) => pattern.test(rest));
  if (op) rest = rest.replace(op[0], " ");
  if (amount) rest = rest.replace(amount[0], " ");
  if ((op && !amount) || /\d/.test(rest)) {
    observe?.("nutrition", "nutrition", "clarify");
    return response([], "Please specify one amount in grams and the serving basis.");
  }
  const qualifiers = tokens(rest.replace(new RegExp(nutrientNames[nutrient],"gi"), " ").replace(/有没有|有哪些|哪些|有吗|的|吗|每条|含量|多少|含有|含/g, " "));
  let missing = 0;
  const results: Choice[] = [];
  for (const {entry, lines} of items.filter(({entry}) => entry.source === "product")) {
    const terms = new Set(tokens([entry.title,...lines].join(" ")));
    if (!qualifiers.every(t => terms.has(t))) continue;
    const actual = measurements(lines, nutrient, basis);
    if (actual === undefined) { missing++; continue; }
    const target = Number(amount?.[1]) / (amount?.[2] === "mg" ? 1000 : 1);
    if (amount && !(op?.[1] ?? ((a,b) => a === b))(actual,target)) continue;
    const label = basis === "100g" ? "100 g" : basis === "unit" ? (measurements(lines,nutrient,"bar") === actual ? "bar" : "serving") : basis;
    results.push({ ...entry, evidence: `${actual} g ${nutrient} per ${label}` });
  }
  observe?.("nutrition", "nutrition", results.length ? "answer_from_guide" : "no_confirmed_match");
  const base = results.length ? "From the brand’s published specifications." : "No confirmed match in this guide.";
  return response(results, base + (missing ? ` Comparable ${nutrient} information is missing for ${missing} product${missing === 1 ? "" : "s"}.` : ""));
}

export function searchGuide(body: string, allowed: QuikrDocumentEntry[], text: string, observe?: ObserveQuikrRule) {
  function finish(rule: string, intent: string, action: string, answer: ReturnType<typeof response>) {
    observe?.(rule, intent, action);
    return answer;
  }
  const q = norm(text)
    .replace(/\bnot more than\b/g, "at most")
    .replace(/\bnot less than\b/g, "at least");
  const allowedById = new Map(allowed.map(({id, source, title, url}) => [id,{id,source,title,url}]));
  const items = body.split(/^## /m).slice(1).flatMap(section => {
    const [,key,...lines] = section.split("\n");
    if (!key?.startsWith("Entry: ")) return [];
    const entry = allowedById.get(decodeURIComponent(key.slice(7)));
    return entry ? [{ entry, lines: lines.filter(s => s.startsWith("- ")).map(s => s.slice(2)),
      keywords: lines.filter(s => s.startsWith(phrasePrefix)).map(s => s.slice(phrasePrefix.length)) }] : [];
  });
  if (unsupportedQuery(q)) return finish("query_guard", "unknown", "no_confirmed_match", noMatch());
  const freeFrom = q.match(/\b([a-z]+)[ -]free\b/);
  if (freeFrom) {
    const claim = freeFrom[1] + " free";
    const qualifiers = tokens(q.replace(freeFrom[0], ""));
    const results = items.filter(({entry}) => entry.source === "product").flatMap(({entry,lines}) => {
      const vocabulary = new Set(tokens([entry.title,...lines].join(" ")));
      if (!qualifiers.every(term => vocabulary.has(term))) return [];
      const evidence = lines.find(line => {
        const normalized = norm(line).replace(/[-‐‑–]/g, " ");
        // Require an affirmative label. Separate references to peanuts and gluten-free prove nothing about peanut-free.
        if (/\b(?:not|non|isn't|unlike|except|may contain)\b/.test(normalized)) return false;
        return (" " + normalized.replace(/[^a-z0-9 ]/g," ") + " ").includes(" " + claim + " ");
      });
      return evidence ? [{ ...entry, evidence }] : [];
    });
    return finish("free_from_label", "product_attribute", results.length ? "answer_from_guide" : "no_confirmed_match",
      response(results, results.length ? "From the brand’s published labels." : "I couldn’t confirm that claim from the brand’s published labels."));
  }
  const numeric = nutrition(q, items, observe);
  if (numeric) return numeric;
  const actions = publishedPhrases(items, q);
  if (actions.length) return actionResponse(actions, observe);
  const exact = items.filter(({entry}) => norm(entry.title) === q.replace(/[.!?]+$/,""));
  if (exact.length === 1) return finish("exact_title", exact[0]!.entry.source, "return_entry", response([exact[0]!.entry], "Found in the brand’s guide."));
  if (exact.length > 1) return finish("exact_title", "ambiguous", "clarify", response([], "Several entries share that name. Please add a detail."));
  if (/\d/.test(q) && !tokens(q).every(t => items.some(({entry,lines}) => tokens([entry.title,...lines].join(" ")).includes(t)))) return finish("numeric_guard", "unknown", "no_confirmed_match", noMatch());
  // Common catalog questions request a published field across visible items.
  const facets: [RegExp, RegExp][] = [
    [/^(?:what|which|show me|list|any)(?: flavors?| flavours?)(?: are (?:there|available)| do you (?:have|offer|carry))?[?!.]*$/, /^flavou?r:/i],
    [/^(?:how many (?:bars|pieces) (?:are |come )?in (?:a|each|the) (?:box|pack)|what pack sizes (?:are available|do you have))[?!.]*$/, /^(?:pack|pack size|size):/i],
  ];
  for (const [question, field] of facets) {
    if (!question.test(q)) continue;
    const rows = items.filter(x => x.entry.source === "product").flatMap(({entry,lines}) => {
      const evidence = lines.find(line => field.test(line));
      return evidence ? [{...entry, evidence}] : [];
    });
    return finish("catalog_facet", "product_attribute", rows.length ? "answer_from_guide" : "no_confirmed_match",
      rows.length ? response(rows,"From the brand’s published specifications.") : noMatch());
  }
  const requested = tokens(q);
  if (!requested.length && !/products?|bars?/.test(q)) return finish("empty_terms", "unknown", "no_confirmed_match", noMatch());
  const routes = [
    ["coupons", /\b(?:coupons?|discounts?|deals?|vouchers?)\b|找优惠/, /^(?:coupons?|discounts?|deals?|vouchers?|wallet|active|today|currently|savings|找优惠)$/],
    ["products", /\b(?:products?|catalog|bars)\b|找商品/, /^(?:browse|all|catalog|shop|carry|找商品)$/],
    ["subscription", /(?:\b(?:subscription|unsubscribe|recurring (?:deliveries|orders?|payments?|shipments?))\b|取消订阅|管理订阅)/, /^(?:subscriptions?|unsubscribe|cancel|stop|end|pause|change|manage|skip|renew|recurring|deliveries|orders?|payments?|shipments?|auto|renewal|off|turn|out|opt|plan|help|订阅|取消订阅|管理订阅)$/],
    ["tracking", /\b(?:track|tracking|shipment|parcel|package|delivery status|order.*arriv(?:e|ing|al)?|where.*order)\b|查物流/, /^(?:track|tracking|shipment|parcel|package|delivery|status|order|arrive|arriving|when|shipped|yet|查物流)$/],
    ["support", /\b(?:return|refund|order help|help with (?:my |an? )?order|order support|customer service)\b|订单售后/, /^(?:return|refund|order|help|support|customer|service|request|contact|reach|订单售后)$/],
  ] as const;
  for (const [key, trigger, vocabulary] of routes) {
    if (!trigger.test(q) || !requested.every(t => vocabulary.test(t))) continue;
    const item = items.find(item => item.entry.id === "shortcut:" + key);
    return finish("service_vocabulary", key, item ? "offer_destination" : "destination_unavailable",
      item ? response([item.entry], "Continue on the brand’s site. You may need to sign in.") : noMatch());
  }
  if (/^(?:my |an? )?order[?!.]*$/.test(q)) return finish("order_disambiguation", "order", "clarify",
    response([], "Do you want to track an order or get order help?"));
  const matches = items.flatMap(({entry,lines}) => {
    if (/\b(flavo[u]?rs?|bars?|ingredients?|snacks?|gluten|kosher|vegan|pack size)\b/.test(q) && entry.source !== "product") return [];
    if (/\b(campaigns?|events?|promotions?)\b/.test(q) && entry.source !== "campaign") return [];
    const vocabulary = new Set(tokens([entry.title,...lines].join(" ")));
    if (!requested.length || !requested.every(t => vocabulary.has(t))) return [];
    const evidence = lines.find(line => requested.some(t => tokens(line).includes(t)));
    return [{ ...entry, ...(evidence && { evidence }) }];
  });
  if (matches.length) return finish("catalog_terms", "guide_search", "return_entry", response(matches,"Found in the brand’s guide."));
  if (/^(?:any |what |which |show me |are there )*(?:current |active |upcoming )?(?:events|campaigns|promotions)[?!.]*$/.test(q)) {
    const live = items.filter(item => item.entry.source === "campaign").map(item => item.entry);
    return finish("published_campaigns", "campaign", live.length ? "return_entry" : "no_confirmed_match",
      live.length ? response(live, "Available on this card.") : noMatch());
  }
  return finish("no_match", "unknown", "no_confirmed_match", noMatch());
}
