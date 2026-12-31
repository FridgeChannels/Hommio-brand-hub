import { it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { outboundPolicy } from "../../src/api/card-outbound.js";
import { parseLinks } from "../../src/services/affiliate.js";
const item="https://www.amazon.com/dp/B000000001?smid=S1";
const link="https://partner.example/x?aa_source=ABC%2B1&tag=ok";
const csv="asin,url\nB000000001,"+link;
it("keeps reviewed links intact and falls back on missing links without legacy tags",()=>{
  const policy=outboundPolicy({amazonOffers:new Map([[item,true]]),affiliateLinks:{[item]:link}});
  for(const source of ["for_you","banner","community"]) expect(policy.resolve(item,source)).toBe(link);
  expect(policy.resolve("https://www.amazon.com/gp/your-account/order-history","amazon_quikr")).toBe("https://www.amazon.com/gp/your-account/order-history");
  expect(policy.resolve("https://partner.example/other")).toBeNull();
  expect(outboundPolicy({affiliateLinks:{},amazonOffers:new Map([[item,true]]),amazonTag:"https://www.amazon.com/dp/B000000001?tag=old"}).resolve(item)).toBe(item);
});
it("checks the approved host and rejects duplicates and personal parameters",async()=>{
  expect(await parseLinks(csv,"partner.example")).toEqual([{asin:"B000000001",url:link}]);
  for(const input of [csv+"\nB000000001,"+link,csv.replace("partner.example","bad.example"),csv+"&sn=secret",csv.replace("https","http")])
    await expect(parseLinks(input,"partner.example")).rejects.toThrow();
});
it("imports atomically by seller and market, isolates brands and stops serving paused links",async()=>{
 const sql=readFileSync("supabase/migrations/20261231090000_affiliate.sql","utf8");
 const db=new PGlite();
 try{
 await db.exec(`create role anon; create role authenticated; create role service_role;
 create table customer(id bigint primary key);insert into customer values(1),(2);
 create table hommio_product(id uuid primary key default gen_random_uuid(),customer_id bigint,channel text,status text,amazon_marketplace text,amazon_seller_id text,asin text,url text);
 insert into hommio_product(customer_id,channel,status,amazon_marketplace,amazon_seller_id,asin,url) values(1,'amazon','active','US','S1','B000000001','${item}');${sql}
 insert into hommio_affiliate_partnership(customer_id,market,platform) values(1,'US','Levanta'),(2,'US','Levanta');`);
 const save=(customer:number,market:string,seller:string,rows=JSON.stringify([{asin:"B000000001",url:link}]))=>db.query("select hommio_affiliate_publish($1,$2,$3,$4,$5,$6,$7,$8)",[customer,market,"Levanta",seller,"https://app.levanta.io/","partner.example","HOMMIO",rows]);
 const get=async(id:number)=>(await db.query("select hommio_affiliate_links($1) as links",[id])).rows[0];
 await save(1,"US","S1");
 expect(await get(1)).toEqual({links:{[item]:link}});
 expect(await get(2)).toEqual({links:{}});
 for(const args of [[2,"US","S1"],[1,"UK","S1"],[1,"US","S2"]] as const)await expect(save(args[0],args[1],args[2])).rejects.toThrow();
 await expect(save(1,"US","S1",'[{"asin":"MISSING","url":"https://partner.example/y"}]')).rejects.toThrow();
 expect(await get(1)).toEqual({links:{[item]:link}});
 await save(1,"US","S1",JSON.stringify([{asin:"B000000001",url:link+"2"}]));
 expect(await get(1)).toEqual({links:{[item]:link+"2"}});
 await db.exec("update hommio_affiliate_partnership set status='paused'");
 expect(await get(1)).toEqual({links:{}});
 await db.exec("set role authenticated");
 await expect(get(1)).rejects.toThrow();
 }finally{await db.close()}
},15000);
it("rejects a stale or unverified seller URL and never uses a link on an unapproved source",()=>{
  const policy=outboundPolicy({affiliateLinks:{[item]:link},amazonOffers:new Map([[item,true]])});
  expect(policy.resolve(item.replace("S1","S2"),"for_you")).toBeNull();
  expect(policy.resolve(item,"quikr")).toBe(item);
  expect(policy.resolve(item,"amazon_review")).toBe(item);
});
