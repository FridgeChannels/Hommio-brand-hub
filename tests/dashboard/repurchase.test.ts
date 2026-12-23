import { expect, it } from "vitest";
import { repurchaseReadiness } from "../../src/api/repurchase-readiness.js";
const shop = "coffee.myshopify.com";
const origin = "https://www.coffee.example";
const tag = "utm_source=coffee&utm_medium=card";
const home = { products: [{id:"coffee",url:origin+"/products/coffee"}], banners: [] };
const facts = { shop, customerSignIn:{status:"Verified" as const,verifiedAt:"2026-12-21T00:00:00Z"}, connected:true, klaviyo:"connected" as const, synced:true, storefront:{domain:shop,origin}, tag,
  brand:"Coffee", home, links:[], boxes:["batch-1"] };

it("completes setup automatically with valid links and registered cards, without preview or sample confirmations", () => {
  const ready = repurchaseReadiness(facts);
  expect(ready.experienceReady).toBe(true);
  expect(ready.complete).toBe(true);
  expect(ready.next).toBeUndefined();
  expect(ready.tasks.filter(t=>t.group==="experience").map(t=>t.id)).toEqual(["home","destinations","services","batch"]);
  const changed=repurchaseReadiness({...facts, tag:tag+"&utm_content=changed"});
  expect(changed.revision).not.toBe(ready.revision);
  expect(changed.complete).toBe(true);
  for (const boxes of [[],null]) {
    expect(repurchaseReadiness({...facts,boxes})).toMatchObject({
      complete:false,experienceReady:true,core:{completed:9,total:10},next:{id:"batch"},
    });
  }
  expect(ready.tasks.map(t=>t.id)).not.toContain("coupons");
  expect(ready.tasks.map(t=>t.id)).not.toContain("tracking");
});

it("requires a verified Klaviyo connection for DTC setup without invalidating card checks", () => {
  const {revision}=repurchaseReadiness(facts);
  for(const [klaviyo,status] of [
    ["disconnected","Not connected"],["refresh_required","Refresh needed"],["unknown","Could not verify"],
  ] as const){
    const view=repurchaseReadiness({...facts,klaviyo});
    expect(view).toMatchObject({complete:false,experienceReady:true,revision,core:{completed:9,total:10,complete:false}});
    expect(view.next).toMatchObject({id:"klaviyo",group:"store",label:"Klaviyo connection",status,
      destination:"/brand/settings/integrations/klaviyo"});
    expect(view.next?.detail).toMatch(/settings.*audience segments/i);
    expect(view.next?.detail).toMatch(/customer activity back to Klaviyo.*write access/i);
  }
  const ready=repurchaseReadiness(facts);
  expect(ready.core).toEqual({completed:10,total:10,complete:true});
  expect(ready.tasks.find(t=>t.id==="klaviyo")).toMatchObject({complete:true,status:"Connected"});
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
  expect(result.core).toEqual({completed:7,total:7,complete:true});
  expect(result.tasks.filter(t=>t.group==="experience").map(t=>t.id)).toEqual(["home","destinations","services","batch"]);
  expect(result.tasks.map(t=>t.id)).not.toContain("domain");
  expect(result.tasks.map(t=>t.id)).not.toContain("klaviyo");
  expect(repurchaseReadiness({...amazon,amazonOffers:{[url]:false}}).experienceReady).toBe(false);
});

it("requires tested customer sign-in only for DTC setup",()=>{
  for (const status of ["Not configured","Verification required","Needs attention"] as const){
    const view=repurchaseReadiness({...facts,customerSignIn:{status,verifiedAt:null}});
    expect(view).toMatchObject({experienceReady:true,core:{completed:9,total:10,complete:false},
      next:{id:"customer-account",status,destination:"/brand/settings/integrations/shopify?section=customer-account"}});
  }
  expect(repurchaseReadiness({...facts,connected:false}).tasks.find(t=>t.id==="customer-account")?.status).toBe("Connect Shopify first");
  const amazon=repurchaseReadiness({...facts,channel:"amazon"});
  expect(amazon.core.total).toBe(7);
  expect(amazon.tasks.find(t=>t.id==="customer-account")).toBeUndefined();
});
