import { createClient } from "@supabase/supabase-js";
import { Readable } from "node:stream";
import type { IncomingMessage, ServerResponse } from "node:http";
import { it, expect, vi } from "vitest";
import { adminForYou } from "../../src/api/admin-for-you.js";

const db=vi.hoisted(()=>vi.fn());
vi.mock("../../src/clients/supabase.client.js",()=>({getSupabase:db}));
vi.mock("../../src/api/tenant-context.js",()=>({getRequestCustomerId:async()=>71,assertRequestCanWriteConfig:vi.fn()}));

it("keeps the current home when a selected collection or directly saved product cannot deliver a purchase",async()=>{
  const shop="coffee.myshopify.com",origin="https://coffee.example";
  const id="7678b14a-83f6-42cf-aab2-3fd72aedcfc1";
  const collectionId="gid://shopify/Collection/9",external_id="gid://shopify/Product/3";
  let productUrl="https://wrong.example/products/coffee",tag="utm_source=coffee";
  let excluded=false;
  const writes:string[]=[];
  db.mockReturnValue(createClient("https://testing.supabase.co","test",{global:{fetch:async(input,init)=>{
    const url=new URL(String(input)), table=url.pathname.split("/").pop()!;
    if(init?.method==="POST"){
      writes.push(table);
      return Response.json({selectedId:collectionId});
    }
    expect(url.searchParams.get("customer_id")).toBe("eq.71");
    if(table==="customer_shopify_config")return Response.json([{shop_domain:shop,status:"active"}]);
    if(table==="hommio_channel_content")return Response.json([{storefront_shop_domain:shop,storefront_origin:origin}]);
    if(table==="hommio_tracking")return Response.json([{channel:"dtc",tag}]);
    if(table==="hommio_dtc_collection_settings")return Response.json([{shop_domain:shop,groups:[{id:collectionId,title:"Coffee",productIds:[external_id]}]}]);
    if(table==="hommio_dtc_collection_exclusion")return Response.json(excluded?[{shop_domain:shop,collection_id:collectionId}]:[]);
    if(table==="hommio_product")return Response.json([{id,title:"Coffee",external_id,url:productUrl,quikr_source:"https://"+shop+"/products/coffee"}]);
    return Response.json([]);
  }}}));
  async function save(picker:boolean) {
    const endpoint=new URL("http://localhost/api/admin/for-you?channel=dtc"+(picker?"&view=products":""));
    const req=Object.assign(Readable.from([Buffer.from(JSON.stringify(picker?{collectionId}:{selected:[id]}))]),
      {method:"POST",headers:{"content-type":"application/json"}});
    let status=0, body;
    const res={setHeader(){},writeHead(code:number){status=code;},end(raw:string){body=JSON.parse(raw);}};
    await adminForYou(req as unknown as IncomingMessage,res as unknown as ServerResponse,endpoint);
    return {status,body};
  }
  for(const picker of [true,false])expect(await save(picker)).toMatchObject({status:400,body:{error:expect.stringMatching(/domain/i)}});
  productUrl=origin+"/products/coffee";
  tag="utm_source=hommio";
  expect(await save(true)).toMatchObject({status:400,body:{error:expect.stringMatching(/HOMMIO.*tracking/i)}});
  expect(writes).toEqual([]);
  tag="utm_source=coffee";
  let preview;
  const res={setHeader(){},writeHead(){},end(raw:string){preview=JSON.parse(raw);}};
  const url=new URL("http://localhost/api/admin/for-you?channel=dtc&view=products");
  url.searchParams.set("previewCollection",collectionId);
  await adminForYou({method:"GET",headers:{}} as IncomingMessage,res as unknown as ServerResponse,url);
  expect(preview).toMatchObject({products:[{title:"Coffee",id}]});
  excluded=true;
  await adminForYou({method:"GET",headers:{}} as IncomingMessage,res as unknown as ServerResponse,url);
  expect(preview).toMatchObject({error:expect.stringMatching(/unavailable/i)});
  excluded=false;
  expect(writes).toEqual([]);
  expect((await save(true)).status).toBe(200);
  expect(writes).toEqual(["hommio_choose_dtc_collection"]);
});
