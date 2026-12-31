import {it, expect} from "vitest";
import {readFileSync} from "node:fs";
import {PGlite} from "@electric-sql/pglite";
it("hides only eligible Amazon reviews, preserves card visibility for other brands and DTC, and restores",async()=>{
  const db=new PGlite();
  const migration=(name:string)=>readFileSync("supabase/migrations/"+name+".sql","utf8");
  try{
    await db.exec(`create role service_role; create role anon; create role authenticated;
      create table hommio_community_setting(customer_id bigint, channel text, enabled boolean);
      create table hommio_product(id uuid default gen_random_uuid(), customer_id bigint,channel text,title text,url text,image_url text,price text,tags text[]);
      create table hommio_community_post(id uuid default gen_random_uuid(), customer_id bigint, channel text, title text,body text,author text,source text,source_url text,image_url text,posted_at timestamptz,rating int,topics text[],product_id uuid,author_display_name text,author_avatar_url text,kind text,discovery_run_id uuid,published_at timestamptz);
      insert into hommio_community_setting values(1,'amazon',true),(2,'amazon',true),(1,'dtc',true);
      insert into hommio_product(customer_id,channel,title) select customer_id,channel,'Bars' from hommio_community_setting;
      insert into hommio_community_post(customer_id,channel,source,kind,body,rating,product_id)
      select customer_id,channel,case when channel='amazon' then 'amazon_review' else 'product_review' end,'review','good',rating,id from hommio_product cross join generate_series(3,4) rating;`);
    await db.exec(migration("20261207121339_hommio_community_youtube_thumbnails"));
    const visible=async()=> (await db.query("select id from hommio_visible_community_post order by id")).rows;
    const before=await visible();
    await db.exec(migration("20261230133000_amazon_community_visibility"));
    expect(await visible()).toEqual(before);
    const set=async(channel:string,rating:number,customer:number,hidden=true)=>
      (await db.query("select hommio_set_amazon_review_hidden($1,id,$2) as ok from hommio_community_post where customer_id=1 and channel=$3 and rating=$4",[customer,hidden,channel,rating])).rows[0].ok;
    expect(await set('dtc',4,1)).toBe(false);
    expect(await set('amazon',3,1)).toBe(false);
    expect(await set('amazon',4,2)).toBe(false);
    expect(await set('amazon',4,1)).toBe(true);
    expect(await visible()).toHaveLength(2);
    expect((await db.query('select * from hommio_amazon_review_library where amazon_hidden')).rows).toHaveLength(1);
    expect(await set('amazon',4,1,false)).toBe(true);
    expect(await visible()).toEqual(before);
    await db.exec("update hommio_community_setting set enabled=false where customer_id=1 and channel='amazon'");
    expect(await set('amazon',4,1)).toBe(false);
  }finally{await db.close();}
},20000);
