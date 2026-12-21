import { expect, it } from "vitest";
import { repurchaseReadiness } from "../../src/api/repurchase-readiness.js";
const shop = "coffee.myshopify.com";
const origin = "https://www.coffee.example";
const tag = "utm_source=coffee&utm_medium=card";
const home = { products: [{id:"coffee",url:origin+"/products/coffee"}], banners: [] };
const facts = { shop, connected:true, synced:true, storefront:{domain:shop,origin}, tag,
  brand:"Coffee", home, links:[], boxes:["batch-1"], confirmations:{} };

it("needs only the base experience and explicit preview and sample checks, no offer or campaign", () => {
  const ready = repurchaseReadiness(facts);
  expect(ready.experienceReady).toBe(true);
  expect(ready.complete).toBe(false);
  const confirmations = {preview:ready.revision, sample:ready.revision};
  expect(repurchaseReadiness({...facts, confirmations}).complete).toBe(true);
  expect(repurchaseReadiness({...facts, confirmations, tag:tag+"&utm_content=changed"}).complete).toBe(false);
  expect(repurchaseReadiness({...facts, confirmations, boxes:[]}).complete).toBe(false);
  expect(ready.tasks.map(t=>t.id)).not.toContain("coupons");
  expect(ready.tasks.map(t=>t.id)).not.toContain("tracking");
});

it("rejects stale domains, missing tracking, unusable products, unsafe banners and broken service links", () => {
  for (const [id, override] of [
    ["domain", {storefront:{domain:"old.myshopify.com",origin}}],
    ["destinations", {tag:"utm_source=hommio"}],
    ["home", {home:{products:[],banners:[]}}],
    ["destinations", {home:{...home, products:[{url:null}]}}],
    ["destinations", {home:{...home,banners:[{destinationType:"activity",url:origin+"?next=https://bad.example"}]}}],
    ["services", {links:["http://unsafe.example"]}],
  ] as const) {
    const status=repurchaseReadiness({...facts,...override});
    expect(status.experienceReady).toBe(false);
    const task=status.tasks.find(t=>t.id===id);
    expect(task?.complete).toBe(false);
    if(id==="domain")expect(task?.detail).toContain("HOMMIO");
  }
});

it("checks an Amazon purchase against its synced offer without requiring a Shopify store, coupon or campaign",()=>{
  const url="https://www.amazon.com/dp/B012345678";
  const amazon={...facts,channel:"amazon" as const,shop:null,storefront:null,tag:null,
    home:{products:[{url}],banners:[]},amazonOffers:{[url]:true}};
  const result=repurchaseReadiness(amazon);
  expect(result.experienceReady).toBe(true);
  expect(result.tasks.map(t=>t.id)).not.toContain("domain");
  expect(repurchaseReadiness({...amazon,amazonOffers:{[url]:false}}).experienceReady).toBe(false);
});
