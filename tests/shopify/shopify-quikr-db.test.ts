import { PGlite } from "@electric-sql/pglite";
import { readFile } from "node:fs/promises";
import { expect, it } from "vitest";

it("fills only current empty DTC slots under the same grant and tracking settings", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon; create role authenticated; create role service_role;
      create table customer_shopify_config(customer_id bigint primary key, shop_domain text, shopify_shop_id text, status text, installed_at timestamptz);
      create table hommio_shopify_signin_settings(customer_id bigint, shop_domain text);
      create table hommio_channel_content(customer_id bigint, channel text, storefront_shop_domain text, storefront_origin text,
        unique(customer_id,channel));
      create table hommio_tracking(customer_id bigint,channel text,tag text);
      create table hommio_quikr_link(customer_id bigint,channel text,shortcut text,title text,purpose text,url text,
        unique(customer_id,channel,shortcut));
      insert into hommio_quikr_link values
        (1,'dtc','tracking','Parcel','my keywords',null),(1,'dtc','support','Team','help','https://tea.example/manual'),
        (1,'amazon','tracking','Amazon','tracking',null);
    `);
    for (const name of ['20261221135930_hommio_storefront_grant','20261223090728_hommio_fill_shopify_quikr'])
      await db.exec(await readFile('supabase/migrations/'+name+'.sql','utf8'));
    await db.exec("insert into customer_shopify_config values(1,'tea.myshopify.com','gid','active','2026-01-01')");
    const fill=async()=> (await db.query(`select hommio_fill_shopify_quikr(1,'tea.myshopify.com','2026-01-01',
      'https://tea.example','utm_source=brand','{"tracking":"https://tea.example/apps/parcel",
      "support":"https://tea.example/pages/contact","subscription":"https://tea.example/pages/club",
      "products":"https://tea.example/pages/products"}') as n`)).rows[0];
    expect(await fill()).toEqual({n:0});
    await db.exec("insert into hommio_tracking values(1,'dtc','utm_source=brand')");
    expect(await fill()).toEqual({n:2});
    expect(await fill()).toEqual({n:0});
    expect((await db.query('select title,purpose,url from hommio_quikr_link order by title')).rows).toEqual([
      {title:'Amazon',purpose:'tracking',url:null},
      {title:'My subscription',purpose:'subscription',url:'https://tea.example/pages/club'},
      {title:'Parcel',purpose:'my keywords',url:'https://tea.example/apps/parcel'},
      {title:'Team',purpose:'help',url:'https://tea.example/manual'}
    ]);
    expect((await db.query('select storefront_origin from hommio_channel_content')).rows[0]).toEqual({storefront_origin:'https://tea.example'});
    await db.exec("update hommio_quikr_link set url=null; update customer_shopify_config set installed_at='2026-01-02'");
    expect(await fill()).toEqual({n:0});
    await db.exec("update customer_shopify_config set shop_domain='new.myshopify.com',installed_at='2026-01-01'");
    expect(await fill()).toEqual({n:0});
    await db.exec("set role anon");
    await expect(fill()).rejects.toThrow(/permission denied for function/);
  } finally {await db.close();}
},15000);
