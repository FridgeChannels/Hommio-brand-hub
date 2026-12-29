import { expect, it } from "vitest";
import { deriveSetupChecklist, parseSetupTask } from "../../src/hommio/setup-checklist.js";
import { readDashboardFacts, buildSampleFacts } from "../../src/hommio/dashboard-facts.js";
import { catalogFor, defaultLayout } from "../../src/dashboard/lib/metric-library.js";

it("launches Amazon without a coupon dependency", () => {
  const setup = deriveSetupChecklist("amazon", { store:"connected", products:true, coupons:null,
    subscription:false, loyalty:false, batch:"configured", published:true, campaign:null,
    choices:{subscription:null,loyalty:null}, attempts:{} });
  expect(setup.tasks.map(t=>t.id)).toEqual(["shopify","products","batch","publish"]);
  expect(setup.complete).toBe(true);
  expect(parseSetupTask("coupons","amazon")).toBeNull();
});
it("uses card visits instead of purchase estimates even in the default layout", () => {
  expect(catalogFor("amazon").map(m=>m.key)).not.toContain("repurchase_rate");
  expect(defaultLayout("amazon")).toContain("amazon_visiting_cards");
  expect(catalogFor("dtc").map(m=>m.key)).toContain("revenue_household");
});
it("counts repeat outbound visits by SN within the period", () => {
  const facts=buildSampleFacts(1,new Date("2026-12-15"));
  facts.events=["a","b","a"].map(sn=>({channel:"amazon",sn,name:"outbound_jump",occurredAt:"2026-12-10T12:00:00Z",properties:{}}));
  const values=readDashboardFacts({facts,from:"2026-12-01T00:00:00Z",to:"2026-12-31T00:00:00Z",channel:"amazon"});
  expect(values.find(m=>m.key==="amazon_visiting_cards")?.display).toBe("2");
  expect(values.find(m=>m.key==="repeat_visit_rate")?.display).toBe("50%");
  expect(values.map(m=>m.key)).not.toContain("revenue_household");
});

it("publishes an ordered Amazon list without changing the Shopify collection", async () => {
  const { readFileSync } = await import("node:fs");
  const { runInNewContext } = await import("node:vm");
  const path = "/brand/settings/amazon-for-you";
  const endpoint = "/api/admin/for-you?view=products&channel=amazon";
  const writes: unknown[] = [];
  const actions = new Map<string, (el?: unknown)=>unknown>();
  const hooks: Array<(ctx: {path:string})=>void> = [];
  const root = { innerHTML:"" };
  const Hub = {
    channel:()=>"amazon", page:()=>{}, beforeNavigate:()=>{}, h:String, button:String, link:String,
    afterRender:(hook:typeof hooks[number])=>hooks.push(hook),
    action:(id:string,handler:()=>void)=>actions.set(id,handler),
    settingsRequest:async (url:string,method:string,body:unknown)=>{
      writes.push({url,method,body});
      return body;
    },
  };
  const window = { Hub, addEventListener:()=>{}, brandAccount:{access:{canWriteConfig:true}},
    takeInitialBrandRead:(url:string)=>url===endpoint?Response.json({
      products:[{id:"a",title:"Oats"},{id:"b",title:"Coffee"},{id:"c",title:"Retired",status:"archived"}],
      selected:["a"],
    }):null };
  runInNewContext(readFileSync("docs/design/brand-hub-v1.1/featured-products.js","utf8"),{
    window,URL,document:{baseURI:"http://localhost/brand-ui-assets/",querySelector:()=>root},
  });
  hooks.forEach(hook=>hook({path}));
  await new Promise(resolve=>setImmediate(resolve));
  expect(root.innerHTML).toContain("Coffee");
  expect(root.innerHTML).not.toContain("Retired");
  actions.get("amazon-list-add")!({value:"b",dataset:{}});
  actions.get("amazon-list-up")!({dataset:{index:"1"}});
  expect(writes).toHaveLength(0);
  await actions.get("amazon-list-save")!();
  expect(writes).toEqual([{url:endpoint,method:"POST",body:{selected:["b","a"]}}]);
  expect(root.innerHTML).toContain("Product list published.");
});

it("registers only catalog operations in the Amazon resource module", async () => {
  const {readFileSync}=await import("node:fs");
  const {runInNewContext}=await import("node:vm");
  const actions:string[]=[];
  const Hub={afterRender:()=>{}, action:(key:string)=>actions.push(key)};
  runInNewContext(readFileSync("docs/design/brand-hub-v1.1/amazon-resources.js","utf8"),{
    window:{Hub},URL,document:{baseURI:"http://localhost/brand-ui-assets/"},
  });
  expect(actions).toContain("amz-catalog-sync");
  expect(actions.join(",")).not.toMatch(/coupon|promotion|offer|code-import/);
});
