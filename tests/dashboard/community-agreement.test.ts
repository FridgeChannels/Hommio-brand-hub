import { PGlite } from "@electric-sql/pglite";
import { readFile } from "node:fs/promises";
import { Readable } from "node:stream";
import { createHash } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { afterEach, expect, it, vi } from "vitest";
import { handleAdminCommunityApi } from "../../src/api/admin-community.js";

const { current, db } = vi.hoisted(() => ({ current: vi.fn(), db: vi.fn() }));
vi.mock("../../src/lib/auth/getCurrentCustomer.js",()=>({getCurrentCustomer:current}));
vi.mock("../../src/clients/supabase.client.js",()=>({getSupabase:db}));
const actor="b5c4082f-35e8-44d6-b510-d5864c1028cf";
const path="/api/admin/community";
async function request(input?:object,site="same-origin") {
  const req=Object.assign(Readable.from(input?[Buffer.from(JSON.stringify(input))]:[]),{
    headers:{"content-type":"application/json","sec-fetch-site":site,host:"127.0.0.1:4180",origin:"http://127.0.0.1:4180"},
    method:input?"POST":"GET"});
  const res={writeHead:vi.fn(),end:vi.fn(),setHeader:vi.fn()};
  await handleAdminCommunityApi(req as unknown as IncomingMessage,res as unknown as ServerResponse,path,
    new URL("http://127.0.0.1:4180"+path+"?view=agreement&channel=dtc"));
  return {status:res.writeHead.mock.calls[0][0],body:JSON.parse(res.end.mock.calls[0][0])};
}
afterEach(()=>vi.unstubAllEnvs());
it("links the snapshot and authenticated operator to an atomic, idempotent brand activation",async()=>{
  const pg=new PGlite();
  try{
    await pg.exec(`create role service_role;create role anon;create role authenticated;
      create table customer(id bigint primary key,auth_user_id uuid,status integer,nickname text);
      insert into customer values (7,'${actor}',1,'Account nickname'),(8,null,1,'Other');
      create table hommio_brand_setting(customer_id bigint primary key, brand_name text);
      insert into hommio_brand_setting values (7,'Trail Oats');
    `);
    await pg.exec(await readFile("supabase/migrations/20261201180000_hommio_community_setting.sql","utf8"));
    await pg.exec(await readFile("supabase/migrations/20261221150208_hommio_community_agreement.sql","utf8"));
    await pg.exec(await readFile("supabase/migrations/20261223022000_hommio_community_switch.sql","utf8"));
    await pg.exec((await readFile("supabase/migrations/20261223081100_hommio_brand_display_name.sql","utf8")).split("create or replace function public.hommio_brand_appearance")[0]);
    await pg.exec(await readFile("supabase/migrations/20261223081200_hommio_brand_display_name_agreement.sql","utf8"));
    await pg.exec(await readFile("supabase/migrations/20261223100200_hommio_community_identity.sql","utf8"));
    await pg.exec(`create table hommio_product(id int,customer_id int,channel text,tags text[],title text,url text,image_url text,price int);
      create table hommio_community_post(id int,customer_id int,channel text,title text,body text,author text,source text,
        source_url text,image_url text,posted_at timestamptz,rating int,topics text[],product_id int,author_display_name text,
        author_avatar_url text,discovery_run_id int,kind text,published_at timestamptz);
      insert into hommio_product(id,customer_id,channel) values (1,7,'dtc'),(2,7,'amazon');
      insert into hommio_community_post(id,customer_id,channel,body,source,product_id,kind,rating) values
        (1,7,'dtc','DTC post','instagram',1,'post',null),(2,7,'amazon','Amazon review','amazon_review',2,'review',5);`);
    await pg.exec(await readFile("supabase/migrations/20261207121339_hommio_community_youtube_thumbnails.sql","utf8"));
    await pg.exec((await readFile("supabase/migrations/20261222112000_hommio_card_community_availability.sql","utf8")).split("-- Return the current registered card")[0]);
    const query=async(sql:string,params:unknown[]=[]) => (await pg.query(sql,params)).rows;
    const evidence=()=>query("select * from hommio_community_agreement");
    const channels=()=>query("select customer_id::int,channel,enabled,sync_enabled,tags from hommio_community_setting order by channel");
    const rpc=vi.fn(async(name:string,p:Record<string,unknown>)=>{
      expect(["hommio_accept_community_agreement","hommio_switch_community"]).toContain(name);
      const args=Object.keys(p).map((k,i)=>k+" => $"+(i+1)).join(",");
      try{return {data:(await query("select "+name+"("+args+") as receipt",Object.values(p)) as any)[0].receipt};}
      catch(error){return {error};}
    });
    db.mockReturnValue({rpc,from:(name:string)=>({select:()=>({eq:(key:string,id:number)=>({
      maybeSingle:async()=>({data:(await query("select * from "+name+" where "+key+"=$1",[id]))[0]??null})
    })})})});
    const identity={customer:{id:7,status:1,nickname:"Account nickname",auth_user_id:actor},authUser:{id:actor}};
    current.mockResolvedValue(null);
    expect((await request()).status).toBe(401);
    current.mockResolvedValue(identity);
    vi.stubEnv("HOMMIO_COMMUNITY_AGREEMENT_SHA256",undefined);
    const {body:terms}=await request();
    expect(terms.available).toBe(true);
    expect(terms.brandName).toBe("Trail Oats");
    expect(terms.version).toBe("1.0");
    expect(terms.text).toBe([
      "Enable Community",
      "By enabling Community, you allow HOMMIO to:",
      "Discover relevant content based on your brand’s preferences.\nAutomatically update the content available to your shoppers.\nDisplay eligible content across your applicable DTC and Amazon channels.",
      "Existing eligible content may appear immediately. You can turn off Community at any time.",
      "I am authorized to enable Community for this brand and agree to the automatic content discovery and display described above.",
    ].join("\n\n")+"\n");
    expect(terms.text).not.toContain("Hommio");
    const print = await readFile("docs/community/Community-Agreement-v"+terms.version+".html","utf8");
    expect(print).toContain(terms.sha256);
    expect(print.split("<main>")[1].split("<footer>")[0].replace(/<[^>]+>/g," ").replace(/\s+/g," ").trim())
      .toBe(terms.text.replace(/\s+/g," ").trim());
    expect(terms.text).toBe(await readFile("docs/community/Community-Agreement-v"+terms.version+".txt","utf8"));
    expect(terms.sha256).toBe(createHash('sha256').update(terms.text).digest('hex'));
    const accept={accepted:true,brandName:terms.brandName,version:terms.version,sha256:terms.sha256,brand:7,actor};
    vi.stubEnv("HOMMIO_COMMUNITY_AGREEMENT_SHA256","0".repeat(64));
    expect((await request()).body.available).toBe(true);
    expect((await request()).body.available).toBe(true);
    expect((await request({...accept,accepted:false})).status).toBe(400);
    expect((await request({...accept,brand:8})).status).toBe(409);
    expect((await request({...accept,actor:"another-user"})).status).toBe(409);
    expect((await request({...accept,sha256:"outdated"})).status).toBe(409);
    expect((await request({...accept,version:"outdated"})).status).toBe(409);
    expect((await request(accept,"cross-site")).status).toBe(403);
    current.mockResolvedValue({...identity,customer:{...identity.customer,status:4}});
    expect((await request(accept)).status).toBe(403);
    expect((await request()).status).toBe(403);
    current.mockResolvedValue(identity);
    expect(rpc).not.toHaveBeenCalled();
    await pg.exec("insert into hommio_community_setting(customer_id,channel,enabled) values(7,'dtc',true)");
    expect((await request(accept)).status).toBe(409);
    expect(await evidence()).toHaveLength(0);
    await pg.exec("delete from hommio_community_setting where customer_id=7;update customer set status=4 where id=7");
    expect((await request(accept)).status).not.toBe(200);
    await pg.exec("update customer set status=1 where id=7;alter table hommio_community_setting add constraint blocked check(channel!='amazon')");
    expect((await request(accept)).status).toBe(503);
    expect(await evidence()).toHaveLength(0);
    expect(await channels()).toHaveLength(0);
    await pg.exec("alter table hommio_community_setting drop constraint blocked;insert into hommio_community_setting(customer_id,channel,tags) values(7,'dtc','{oats}')");
    await pg.exec("update hommio_brand_setting set brand_name='Updated'");
    expect((await request(accept)).status).toBe(409);
    expect(await evidence()).toHaveLength(0);
    await pg.exec("update hommio_brand_setting set brand_name='Trail Oats'");
    const result=await request(accept);
    expect(result.status).toBe(200);
    expect(result.body.receipt).toMatchObject({customer_id:7,auth_user_id:actor,brand_name:"Trail Oats",version:terms.version,agreement_text:terms.text,sha256:terms.sha256,channel:"dtc"});
    expect(result.body.receipt.accepted_at).toBeTruthy();
    expect((await request(accept)).body.receipt.id).toBe(result.body.receipt.id);
    expect((await request()).body.receipt.id).toBe(result.body.receipt.id);
    await pg.exec("update hommio_brand_setting set brand_name='Renamed Trail Oats' where customer_id=7");
    const renamed=(await request()).body;
    expect(renamed.brandName).toBe("Renamed Trail Oats");
    expect(renamed.receipt.brand_name).toBe("Trail Oats");
    expect(await evidence()).toHaveLength(1);
    const actor2="2a0cbad2-27ac-4906-8eeb-506640e88451";
    await query("update customer set auth_user_id=$1 where id=8",[actor2]);
    current.mockResolvedValue({customer:{id:8,status:1,auth_user_id:actor2},authUser:{id:actor2}});
    expect((await request()).body.receipt).toBeNull();
    expect((await request(accept)).status).toBe(409);
    current.mockResolvedValue(identity);
    await pg.exec("set role service_role");
    await expect(query("delete from hommio_community_agreement")).rejects.toMatchObject({code:"42501"});
    await pg.exec("reset role");
    expect(await channels()).toEqual(["amazon","dtc"].map(channel=>({customer_id:7,channel,enabled:true,sync_enabled:false,tags:channel==="dtc"?["oats"]:[]})));
    const receiptBeforeSwitch=(await request()).body.receipt;
    const off={action:"turn-off",confirmed:true,brand:7,actor};
    const on={...off,action:"turn-on"};
    const visibility=()=>query("select hommio_community_available(7,'dtc') dtc,hommio_community_available(7,'amazon') amazon");
    expect(await visibility()).toEqual([{dtc:true,amazon:true}]);
    expect((await request({...off,confirmed:false})).status).toBe(400);
    expect((await request({...off,brand:8})).status).toBe(409);
    expect((await request({...off,actor:actor2})).status).toBe(409);
    expect((await request(off,"cross-site")).status).toBe(403);
    current.mockResolvedValue({...identity,authUser:{id:actor2}});
    expect((await request(off)).status).toBe(403);
    current.mockResolvedValue(identity);
    await pg.exec("insert into hommio_community_setting(customer_id,channel,enabled) values(8,'amazon',true)");
    await pg.exec("alter table hommio_community_setting add constraint block_dtc check (channel <> 'dtc' or enabled)");
    expect((await request(off)).status).toBe(503);
    expect(await visibility()).toEqual([{dtc:true,amazon:true}]);
    await pg.exec("alter table hommio_community_setting drop constraint block_dtc");
    vi.stubEnv("HOMMIO_COMMUNITY_AGREEMENT_SHA256",undefined);
    expect((await request(off)).body).toMatchObject({enabled:false});
    expect((await request(off)).status).toBe(200);
    expect(await visibility()).toEqual([{dtc:false,amazon:false}]);
    expect(await query("select * from hommio_visible_community_post")).toHaveLength(0);
    expect(await query("select * from hommio_community_post")).toHaveLength(2);
    expect(await query("select enabled from hommio_community_setting where customer_id=8")).toEqual([{enabled:true}]);
    expect((await request()).body.receipt).toEqual(receiptBeforeSwitch);
    expect(await query("select to_jsonb(a) as receipt from hommio_community_agreement a")).toEqual([{receipt:result.body.receipt}]);
    expect((await request(accept)).status).toBe(409);
    expect((await request(on)).body).toMatchObject({enabled:true});
    expect(await visibility()).toEqual([{dtc:true,amazon:true}]);
    expect(await query("select tags from hommio_community_setting where customer_id=7 and channel='dtc'")).toEqual([{tags:["oats"]}]);
    expect(await query("select has_function_privilege('authenticated','hommio_switch_community(bigint,uuid,boolean,text)','execute') as exposed")).toEqual([{exposed:false}]);
    await pg.exec("update hommio_community_setting set enabled=false");
    expect((await request(on)).status).toBe(409);
    expect((await request(accept)).status).toBe(409);
    expect((await channels()).every((x:any)=>!x.enabled)).toBe(true);
    // A test brand that accepted the previous draft under the same version can still resume.
    const oldText = "Previous v1.0 draft";
    const oldDigest = createHash("sha256").update(oldText).digest("hex");
    await query("insert into customer values (9,$1,1,'Previous draft brand')",[actor2]);
    await query("select hommio_accept_community_agreement(9,$1,'dtc','1.0',$2,$3,true)",[actor2,oldText,oldDigest]);
    current.mockResolvedValue({customer:{id:9,status:1,auth_user_id:actor2},authUser:{id:actor2}});
    const historical = (await request()).body.receipt;
    expect(historical.agreement_text).toBe(oldText);
    expect((await request({...off,brand:9,actor:actor2})).body).toMatchObject({enabled:false});
    expect((await request({...on,brand:9,actor:actor2})).body).toMatchObject({enabled:true});
    expect((await request()).body.receipt).toEqual(historical);
    expect(await query("select has_table_privilege('authenticated','hommio_community_agreement','select') as exposed,has_table_privilege('service_role','hommio_community_agreement','update') as editable")).toEqual([{exposed:false,editable:false}]);
  }finally{await pg.close();}
},20000);
