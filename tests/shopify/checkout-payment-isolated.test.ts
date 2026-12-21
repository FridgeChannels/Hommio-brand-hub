import { PGlite } from "@electric-sql/pglite";
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import { Readable } from "node:stream";
import type { IncomingMessage, ServerResponse } from "node:http";
import { expect, it, vi } from "vitest";
import { handleConsumerCards } from "../../src/api/consumer-cards.js";
import { handleShopifyOrdersPaymentWebhook } from "../../src/api/webhooks/shopify-orders-payment.js";

const rpc = vi.hoisted(() => vi.fn());
const upsert = vi.hoisted(() => vi.fn());
vi.mock("../../src/clients/supabase.client.js", () => ({
  getSupabase: () => ({ rpc, from:(table:string) => {expect(table).toBe("hommio_event");return {upsert};} }),
}));
vi.mock("../../src/config/env.js", () => ({env:{shopifyAppHost:"http://localhost",shopifyClientSecret:"isolated-test-secret"}}));
vi.mock("../../src/repositories/customer-shopify-config.repo.js", () => ({
  getShopifyConfigByWebhookTenantKey: async (key:string) => key==="test-tenant" ? {customer_id:9017,shop_domain:"pantry.example.test"} : null
}));
vi.mock("../../src/clients/secrets.client.js", () => ({
  hasSecret:async()=>false,shopifyWebhookSecretRef:()=>"local-test",resolveSecret:vi.fn()
}));

it("separates card checkout from signed paid order, replay and reversal in embedded PostgreSQL", async () => {
  const db=new PGlite();
  const shop="pantry.example.test", sn="PAY-TEST", shopper="99021", order="74001";
  const operation="67657374-0000-4000-8000-000000000001", token="67657374-0000-4000-8000-000000000002";
  vi.stubEnv("NODE_ENV","development");vi.stubEnv("SUPABASE_URL","http://127.0.0.1:58531");vi.stubEnv("HOMMIO_CONSUMER_ORIGIN","http://127.0.0.1:5173");
  try {
    const source=readFileSync("supabase/migrations/20261207163000_hommio_earn_actions.sql","utf8");
    const table=source.match(/create table public.hommio_purchase_intent \([\s\S]*?\n\);/)![0];
    const settle=source.match(/create function public.hommio_settle_purchase_points\([\s\S]*?end \$\$;/)![0];
    await db.exec(`
      create table hommio_event(id uuid primary key,customer_id bigint,channel text,sn text,name text,properties jsonb);
      create table hommio_card(customer_id bigint,sn text,primary key(customer_id,sn));
      create table customer_shopify_config(customer_id bigint,shop_domain text,status text);
      create table hommio_point_ledger(customer_id bigint,sn text,action_key text,points int,created_at timestamptz default now(),operation_id uuid);
      create table hommio_action_def(key text,active boolean);
      create table hommio_brand_action(customer_id bigint,action_key text,enabled boolean,earning_points_published_at timestamptz,
        points integer,max_points integer,max_completions_per_day integer);
      create function hommio_card_context(s text) returns table(customer_id bigint,channel text) language sql as
        'select customer_id,''dtc''::text from public.hommio_card where sn=s';
      create function hommio_toki_program(bigint,text) returns boolean language sql as 'select false';
      ${table}
      ${settle}
      insert into hommio_card values(9017,'PAY-TEST');
      insert into customer_shopify_config values(9017,'pantry.example.test','active');
      insert into hommio_action_def values('purchase_completed',true);
      insert into hommio_brand_action values(9017,'purchase_completed',true,now()-interval '1 day',3,null,null);
    `);
    await db.query("insert into hommio_purchase_intent(id,customer_id,sn,shop_domain,shopper,product,expires_at) values($1,9017,$2,$3,$4,'90171',now()+interval '1 hour')",[token,sn,shop,shopper]);
    upsert.mockImplementation(async r=>{
      await db.query("insert into hommio_event values($1,$2,$3,$4,$5,$6) on conflict(id) do nothing",[r.id,r.customer_id,r.channel,r.sn,r.name,JSON.stringify(r.properties)]);
      return {error:null};
    });
    rpc.mockImplementation((name,p)=>{
      if(name==="hommio_card_program_context")return {maybeSingle:async()=>({data:p.p_sn===sn?{customer_id:9017,sn,channel:"dtc"}:null,error:null})};
      if(name==="hommio_observe_purchase_delivery")return Promise.resolve({error:null});
      expect(name).toBe("hommio_settle_purchase_points");
      return db.query("select hommio_settle_purchase_points($1,$2,$3,$4,$5,$6,$7,$8,$9)",[p.p_customer,p.p_shop,p.p_order,p.p_shopper,p.p_token,p.p_paid,p.p_cancelled,p.p_updated,p.p_products]).then(()=>({error:null}));
    });
    async function click(name:string){
      const req=Object.assign(Readable.from([Buffer.from(JSON.stringify({id:operation,name,properties:{line_count:"1",unit_count:"2"}}))]),{method:"POST",headers:{"content-type":"application/json"}});
      const res={setHeader:vi.fn(),writeHead:vi.fn(),end:vi.fn()};
      await handleConsumerCards(req as unknown as IncomingMessage,res as unknown as ServerResponse,new URL("http://localhost/api/consumer/cards/"+sn+"/events"));
      return res.writeHead.mock.calls[0][0];
    }
    const updated=new Date().toISOString();
    function deliver(status:string,id=shopper,valid=true) {
      const topic=status==="paid"?"orders/paid":"orders/updated";
      const rawBody=Buffer.from(JSON.stringify({id:order,customer:{id},updated_at:updated,financial_status:status,total_price:"25.00",
        note_attributes:[{name:"_hommio_purchase",value:token}],line_items:[{id:"101",product_id:"90171",quantity:2}],refunds:[]}));
      const headers={"x-shopify-shop-domain":shop,"x-shopify-topic":topic,
        "x-shopify-hmac-sha256":createHmac("sha256",valid?"isolated-test-secret":"incorrect-test-secret").update(rawBody).digest("base64")};
      return handleShopifyOrdersPaymentWebhook({headers,rawBody},"test-tenant");
    }
    async function state(){return (await db.query("select order_id,shopper,points,reversed from hommio_purchase_intent")).rows[0];}
    expect(await click("checkout_started")).toBe(200);
    expect(await click("checkout_started")).toBe(200);
    expect(await click("order_paid")).toBe(400);
    expect((await db.query("select id,name,properties from hommio_event")).rows).toEqual([{id:operation,name:"checkout_started",properties:{source:"registered_card",entry:"cart",line_count:1,unit_count:2}}]);
    expect((await deliver("paid",shopper,false)).status).toBe(401);
    for(const status of ["pending","authorized","partially_paid"])expect((await deliver(status)).status).toBe(200);
    expect((await deliver("paid","99022")).status).toBe(200);
    expect((await state()).order_id).toBeNull();
    expect((await deliver("paid")).status).toBe(200);
    expect((await deliver("paid")).status).toBe(200);
    expect(await state()).toEqual({order_id:order,shopper,points:3,reversed:false});
    expect((await db.query("select points from hommio_point_ledger")).rows).toEqual([{points:3}]);
    expect((await deliver("refunded")).status).toBe(200);
    expect((await state()).reversed).toBe(true);
    expect((await db.query("select sum(points)::int as net from hommio_point_ledger")).rows).toEqual([{net:0}]);
  }finally{vi.unstubAllEnvs();await db.close();}
},30000);
