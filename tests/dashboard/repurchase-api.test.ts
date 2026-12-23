import { createClient } from "@supabase/supabase-js";
import { Readable } from "node:stream";
import type { IncomingMessage, ServerResponse } from "node:http";
import { it, expect, vi } from "vitest";
import { handleSetupStatus } from "../../src/api/admin-setup-status.js";

const {db, account} = vi.hoisted(()=>({db:vi.fn(), account:vi.fn()}));
vi.mock("../../src/clients/supabase.client.js",()=>({getSupabase:db}));
vi.mock("../../src/lib/auth/getCurrentCustomer.js",()=>({getCurrentCustomer:account}));
vi.mock("../../src/clients/secrets.client.js",()=>({hasSecret:async()=>true}));
const endpoint = new URL("http://localhost/api/admin/setup-status?view=checklist&channel=dtc&readiness=1&customer_id=88");
async function call(body?:unknown, url=endpoint) {
  const req=Object.assign(Readable.from(body?[Buffer.from(JSON.stringify(body))]:[]),{
    method:body?"POST":"GET",headers:{"content-type":"application/json"}});
  let status=0, data;
  const res={setHeader(){},writeHead(code:number){status=code;},end(raw:string){data=JSON.parse(raw);}};
  await handleSetupStatus(req as unknown as IncomingMessage,res as unknown as ServerResponse,url);
  return {status,body:data as unknown as {revision:string;complete:boolean;experienceReady:boolean}};
}

it("uses the authenticated brand's live setup for both views and never reads or writes manual confirmations", async()=>{
  const owner={customer:{id:71,status:1},authUser:{id:"qa"}};
  account.mockResolvedValue(owner);
  vi.stubEnv("HOMMIO_CONSUMER_ORIGIN","https://consumer.example");
  const saved=new Map();
  let tag="utm_source=coffee";
  let linked=false, connectionReads=0, verificationReads=0;
  const shop="coffee.myshopify.com", origin="https://coffee.example";
  db.mockReturnValue(createClient("https://testing.supabase.co","test",{global:{fetch:async(input,init)=>{
    const url=new URL(String(input)), table=url.pathname.split("/").pop();
    if(table==="hommio_profile_for_you_read"){
      expect(JSON.parse(String(init?.body))).toMatchObject({p_customer:71,p_draft:null,p_channel:"dtc"});
      return Response.json({presentation:{appearance:{name:"Coffee"},storefront:{domain:shop,origin},dtcTag:tag},
        published:{products:[{url:origin+"/products/a"}],banners:[],campaignIds:[]}});
    }
    if(table==="hommio_content_block"&&init?.method==="POST"){
      const row=JSON.parse(String(init.body));
      expect(row.customer_id).toBe(71);
      saved.set(row.id,row);
      return Response.json([]);
    }
    expect(url.searchParams.get("customer_id")).toBe("eq.71");
    if(table==="customer_klaviyo_config"){
      connectionReads++;
      return Response.json(linked?[{oauth_token_ref:"qa-klaviyo",account_name:"Coffee"}]:[]);
    }
    if(table==="customer_shopify_config")return Response.json([{shop_domain:shop,status:"active",access_token_ref:"test",customer_account_type:"public",
      shopify_customer_account_client_id:"35a7058d-a6dd-4aa4-814a-d281fb004c02",customer_account_revision:"v1",
      customer_account_verified_at:"2026-12-21T00:00:00Z",customer_account_verified_callback:"https://consumer.example/api/consumer/shopify/callback"}]);
    if(table==="hommio_product")return Response.json([{id:"a"}]);
    if(table==="order")return Response.json([{hommio_box:[{id:"box1"}]}]);
    if(table==="hommio_content_block"&&url.searchParams.get("block_type")==="eq.brand_setup_verification"){
      verificationReads++;
      return Response.json([...saved.values()]);
    }
    return Response.json([]);
  }}}));
  const initial=await call();
  expect(initial.body).toMatchObject({experienceReady:true,complete:false});
  expect(initial.body).toMatchObject({next:{id:"klaviyo",status:"Not connected"},core:{completed:9,total:10}});
  expect(connectionReads).toBe(1);
  expect((await call(undefined,new URL(endpoint.href+"&scope=experience"))).body).toMatchObject({experienceReady:true});
  expect(connectionReads).toBe(1);
  const verify={action:"confirm-check",task_id:"preview",revision:initial.body.revision};
  account.mockResolvedValueOnce({...owner,customer:{id:71,status:2}});
  expect((await call(verify)).status).toBe(403);
  expect((await call(verify)).status).toBe(400);
  expect((await call({...verify,task_id:"sample"})).status).toBe(400);
  const dashboard=new URL(endpoint.href+"&scope=dashboard");
  expect((await call(undefined,dashboard)).body).toMatchObject({complete:false,core:{completed:9,total:10}});
  linked=true;
  expect((await call()).body.complete).toBe(true);
  expect((await call(undefined,dashboard)).body).toMatchObject({complete:true,core:{completed:10,total:10}});
  tag="utm_source=hommio";
  expect((await call(verify)).status).toBe(400);
  expect((await call()).body).toMatchObject({experienceReady:false,complete:false,next:{id:"destinations"}});
  expect(saved.size).toBe(0);
  expect(verificationReads).toBe(0);
});

it("distinguishes a new Shopify connection, revoked access and unknown status on the DTC dashboard using one store read",async()=>{
  account.mockResolvedValue({customer:{id:71,status:1},authUser:{id:"qa"}});
  for(const state of ["disconnected","attention","connected","unknown"]){
    let reads=0;
    db.mockReturnValue(createClient("https://testing.supabase.co","test",{global:{fetch:async input=>{
      const table=new URL(String(input)).pathname.split("/").pop();
      if(table==="customer_shopify_config"){
        reads++;
        if(state==="unknown")return Response.json({code:"57014"},{status:400});
        return Response.json(state==="disconnected"?[]:[{shop_domain:"coffee.myshopify.com",
          status:state==="attention"?"revoked":"active",access_token_ref:"test"}]);
      }
      if(table==="hommio_profile_for_you_read")return Response.json({presentation:{},published:{banners:[],products:[],campaignIds:[]}});
      return Response.json([]);
    }}}));
    const result=await call(undefined,new URL(endpoint.href+"&scope=dashboard"));
    expect(result.body).toMatchObject({shopifyState:state,core:{total:10},complete:false});
    expect(reads).toBe(1);
  }
});

it.each(["customer_shopify_config","customer_klaviyo_config"])("streams dashboard connections independently when %s is slow, before card checks and without duplicate reads",async slow=>{
  account.mockResolvedValue({customer:{id:71,status:1},authUser:{id:"qa"}});
  const chunks:string[]=[], reads:string[]=[];
  let early=false, independent=false;
  db.mockReturnValue(createClient("https://testing.supabase.co","test",{global:{fetch:async input=>{
    const table=new URL(String(input)).pathname.split("/").pop()!;
    reads.push(table);
    if(table===slow){
      await new Promise(resolve=>setTimeout(resolve,25));
      const first=slow==="customer_shopify_config"?"klaviyo":"shopifyState";
      independent=chunks.length===1&&first in JSON.parse(chunks[0]);
    }
    if(table==="customer_shopify_config")return Response.json([{shop_domain:"coffee.myshopify.com",status:"revoked"}]);
    if(table==="hommio_profile_for_you_read"){
      await new Promise(resolve=>setTimeout(resolve,65));
      early=chunks.some(line=>JSON.parse(line).shopifyState==="attention")&&chunks.some(line=>JSON.parse(line).klaviyo?.status==="Not connected");
      return Response.json({presentation:{},published:{banners:[],products:[],campaignIds:[]}});
    }
    return Response.json([]);
  }}}));
  const res={setHeader(){},writeHead(){},write(raw:string){chunks.push(raw);},end(raw:string){chunks.push(raw);}};
  await handleSetupStatus({method:"GET",headers:{}} as IncomingMessage,res as unknown as ServerResponse,
    new URL(endpoint.href+"&progressive=1&scope=dashboard"));
  expect(early).toBe(true);
  expect(independent).toBe(true);
  expect(chunks.slice(0,-1).map(line=>JSON.parse(line))).toEqual(expect.arrayContaining([
    {canWrite:true,shopifyState:"attention"},{canWrite:true,klaviyo:{status:"Not connected",complete:false}},
  ]));
  expect(JSON.parse(chunks.at(-1)!)).toMatchObject({shopifyState:"attention",core:{total:10},complete:false});
  for(const table of ["customer_shopify_config","customer_klaviyo_config"])expect(reads.filter(t=>t===table)).toHaveLength(1);
  expect(reads).not.toContain("hommio_for_you_presentation");
});

it("sends the saved brand and Klaviyo status independently, before registration checks finish",async()=>{
  account.mockResolvedValue({customer:{id:71,status:1},authUser:{id:"qa"}});
  const chunks:string[]=[];
  let early=false;
  db.mockReturnValue(createClient("https://testing.supabase.co","test",{global:{fetch:async input=>{
    const table=new URL(String(input)).pathname.split("/").pop();
    if(table==="hommio_profile_for_you_read")return Response.json({
      presentation:{dtcTag:"utm_source=coffee",appearance:{name:"Coffee"}},published:{banners:[],products:[],campaignIds:[]}});
    if(table==="order"){
      await new Promise(resolve=>setTimeout(resolve,30));
      early=chunks.some(line=>JSON.parse(line).brand==="Coffee") &&
        chunks.some(line=>JSON.parse(line).klaviyo?.status==="Not connected");
    }
    return Response.json([]);
  }}}));
  const req={method:"GET",headers:{}} as IncomingMessage;
  const res={setHeader(){},writeHead(){},write(raw:string){chunks.push(raw);},end(raw:string){chunks.push(raw);}};
  await handleSetupStatus(req,res as unknown as ServerResponse,new URL(endpoint.href+"&progressive=1"));
  expect(early).toBe(true);
  expect(chunks.slice(0,-1).map(line=>JSON.parse(line))).toEqual(expect.arrayContaining([
    {brand:"Coffee"}, {klaviyo:{status:"Not connected",complete:false}},
  ]));
  expect(JSON.parse(chunks.at(-1)!)).toMatchObject({complete:false,experienceReady:false});
});

it("preserves the brand and domain when home verification is unavailable and does not wait for the home query to show them",async()=>{
  account.mockResolvedValue({customer:{id:71,status:1},authUser:{id:"qa"}});
  const chunks:string[]=[];
  let storeShown=false;
  const shop="coffee.myshopify.com";
  db.mockReturnValue(createClient("https://testing.supabase.co","test",{global:{fetch:async input=>{
    const table=new URL(String(input)).pathname.split("/").pop();
    if(table==="customer_shopify_config")return Response.json([{shop_domain:shop,status:"active",access_token_ref:"test"}]);
    if(table==="hommio_for_you_presentation")return Response.json({
      dtcTag:"utm_source=coffee",appearance:{name:"Coffee"},storefront:{domain:shop,origin:"https://coffee.example"}});
    if(table==="hommio_profile_for_you_read"||table==="hommio_profile_preview"){
      await new Promise(resolve=>setTimeout(resolve,25));
      storeShown=chunks.some(line=>JSON.parse(line).brand==="Coffee") &&
        chunks.some(line=>JSON.parse(line).customerSignIn?.status==="Not configured");
      return Response.json({code:"57014"},{status:400});
    }
    return Response.json([]);
  }}}));
  const res={setHeader(){},writeHead(){},write(raw:string){chunks.push(raw);},end(raw:string){chunks.push(raw);}};
  await handleSetupStatus({method:"GET",headers:{}} as IncomingMessage,res as unknown as ServerResponse,new URL(endpoint.href+"&progressive=1"));
  expect(storeShown).toBe(true);
  expect(chunks.slice(0,-1).map(line=>JSON.parse(line))).toContainEqual({brand:"Coffee"});
  expect(JSON.parse(chunks.at(-1)!).tasks).toEqual(expect.arrayContaining([
    expect.objectContaining({id:"klaviyo",complete:false}),
    expect.objectContaining({id:"domain",complete:true}),
    expect.objectContaining({id:"home",complete:false})]));
});
