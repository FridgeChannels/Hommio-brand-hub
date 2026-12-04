import { describe, expect, it } from "vitest";
import { renderGuide, searchGuide, type GuideEntry } from "../../src/hommio/quikr-guide.js";

const product = (id: string, detail: string): GuideEntry => ({ id, source: "product", title: id, url: "", details: [detail] });
const rows: GuideEntry[] = [
  product("Almond", "Protein: 10 g per bar"), product("Cocoa", "Protein: 12 g per bar"),
  product("Vanilla", "Protein: 20 g per 100 g"), product("Mint", "Mint flavor"),
  { id: "shortcut:subscription", source: "link", title: "Member portal", url: "https://shop.example/account", details: ["Manage your subscription"] },
];
const doc = renderGuide("dtc", rows);
const ask = (q: string, entries = rows) => searchGuide(doc, entries, q);
describe("registered Quikr guide", () => {
  it.each(["any bars with over 10 grams of protein?", "有没有蛋白质超过10克的？", "which bars have more than ten grams of protein?"])("checks a strict threshold: %s", q => {
    expect(ask(q).results.map(x => x.title)).toEqual(["Cocoa"]);
    expect(ask(q).explanation).toMatch(/incomplete|missing|not listed|could not|not comparable/i);
  });
  it("includes equality only when asked", () => expect(ask("at least 10g of protein").results.map(x => x.title)).toEqual(["Almond","Cocoa"]));
  it("uses the specified serving basis", () => expect(ask("more than 10g protein per 100 g").results.map(x => x.title)).toEqual(["Vanilla"]));
  it("filters flavor and the numeric condition together", () => expect(ask("does Almond have over 10g protein?").found).toBe(false));
  it("cannot return facts from a different card", () => expect(ask("over 10g protein", [rows[0]!]).found).toBe(false));
  it("recognizes informal service requests", () => expect(ask("How do I stop my recurring deliveries?").result?.id).toBe("shortcut:subscription"));
  it("looks up a description", () => expect(ask("which one comes in mint flavor?").result?.title).toBe("Mint"));
  it.each(["will mint cure arthritis?", "will my subscription cure arthritis?", "I don't want to cancel my subscription", "over 10g protein and under 2g sugar", "what is the weather?"])("does not drop unsupported conditions: %s", q => expect(ask(q).found).toBe(false));
  it("does not reinterpret markdown inside product text as another record", () => {
    const guide = renderGuide("dtc", [product("Mint", "mint\n### Cocoa\nProtein: 88 g per bar"), product("Cocoa","No nutrition listed")]);
    expect(searchGuide(guide, [product("Cocoa","")], "above 10g protein").found).toBe(false);
  });
});

it("reads common nutrition table labels without switching the reference unit", () => {
  const table = [product("Plain","Protein per bar: 10 g"), product("Light","Protein per 100g: 11 g")];
  expect(searchGuide(renderGuide("dtc",table), table, "not more than 10 grams of protein per bar").results.map(x => x.title)).toEqual(["Plain"]);
});

it("a model paraphrase cannot drop an unknown attribute or leak the brand guide", async () => {
  const {matchQuikrGuide} = await import("../../src/hommio/quikr-interpret.js");
  const send = async (_: unknown, init?: RequestInit) => {
    expect(String(init?.body)).not.toContain("Member portal");
    return Response.json({choices:[{message:{content:JSON.stringify({intent:"search",query:"mint"})}}]});
  };
  const result = await matchQuikrGuide(doc, rows, "have you got a vegan mint option?", "test", send);
  expect(result.found).toBe(false);
});

it("enriches only matching confirmed Amazon listings and refuses ambiguous seller accounts", async () => {
  const { addConfirmedDetails } = await import("../../src/repositories/quikr-amazon.js");
  const entry = { ...product("Published","B000000007"),url:"https://www.amazon.com/dp/B000000007" };
  const listing = {asin:"B000000007",sku:"BAR12",variant_size:"12 pack",amazon_seller_pdp_url:entry.url,selling_account_id:"a"};
  addConfirmedDetails([entry],[{...listing,asin:"B000000008"}]);
  addConfirmedDetails([entry],[listing,{...listing,selling_account_id:"b"}]);
  expect(entry.details).toEqual(["B000000007"]);
  addConfirmedDetails([entry],[listing]);
  expect(entry.details).toEqual(["B000000007","SKU: BAR12","Size: 12 pack"]);
});

it.each(["Where is my order?", "When will my order arrive?"])("distinguishes tracking from order support: %s", query => {
  const routes: GuideEntry[] = ["support","tracking"].map(k=>({id:"shortcut:"+k,source:"link",title:k,url:"https://shop.example/"+k,details:[]}));
  expect(searchGuide(renderGuide("dtc",routes),routes,query).results.map(x=>x.id)).toEqual(["shortcut:tracking"]);
});

it("requires the actual free-from claim on a single label", () => {
  const entries = [product("Peanut","Dietary: gluten-free"),product("Other","Not gluten-free")];
  const guide = renderGuide("dtc",entries);
  expect(searchGuide(guide,entries,"any peanut-free bars?").found).toBe(false);
  expect(searchGuide(guide,entries,"any gluten-free bars?").results.map(x=>x.title)).toEqual(["Peanut"]);
});

it("keeps identifying search text out of the interpreter and analytics", async () => {
  const {containsPrivateQuikrDetails,matchQuikrGuide} = await import("../../src/hommio/quikr-interpret.js");
  const q = "track order #123456";
  expect(containsPrivateQuikrDetails(q)).toBe(true);
  expect(containsPrivateQuikrDetails("more than 10g protein")).toBe(false);
  const result = await matchQuikrGuide(doc,rows,q,"test",async()=>{throw Error("Unexpected provider request")});
  expect(result.explanation).toContain("verify");
  expect(result.found).toBe(false);
});

it("prefers a published brand action for its phrases, while keeping other questions scoped", () => {
  const action: GuideEntry = {
    id:"link:cancel",title:"Manage your plan",source:"link",url:"https://shop.example/subscriptions/manage?utm_source=qa",
    details:["Sign in to view the subscription."],keywords:["cancel subscription","取消自动续购"],
  };
  const entries=[...rows,action];
  const guide=renderGuide("dtc",entries);
  const find=(q: string, available=entries)=>searchGuide(guide,available,q);
  expect(find("Please cancel my subscription")).toMatchObject({
    result:{id:action.id,url:action.url},autoNavigate:false,cancelApiCalled:false,
  });
  expect(find("请帮我取消自动续购").result?.id).toBe(action.id);
  expect(find("Manage my subscription").result?.id).toBe("shortcut:subscription");
  expect(find("Don't cancel my subscription").found).toBe(false);
  expect(find("Please cancel my subscription",rows).result?.id).toBe("shortcut:subscription");
  expect(find("cancel the order").found).toBe(false);
  expect(guide).toContain("Match phrase: cancel subscription");
});
