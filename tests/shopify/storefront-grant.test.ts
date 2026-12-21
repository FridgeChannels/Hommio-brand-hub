import { PGlite } from "@electric-sql/pglite";
import { readFile } from "node:fs/promises";
import { expect, it } from "vitest";

it("queues only new grants, invalidates trusted domains atomically, and rejects late verification", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon; create role authenticated;
      create table customer_shopify_config(customer_id bigint primary key, shop_domain text, shopify_shop_id text, status text, installed_at timestamptz);
      create table hommio_shopify_signin_settings(customer_id bigint, shop_domain text);
      create table hommio_channel_content(customer_id bigint, channel text, storefront_shop_domain text, storefront_origin text,
        unique(customer_id,channel));
      insert into hommio_channel_content values (1,'dtc','old.myshopify.com','https://old.example'),
        (2,'dtc','standalone.myshopify.com','https://standalone.example');
      insert into hommio_shopify_signin_settings values(1,'old.myshopify.com');
      insert into customer_shopify_config values(3,'old.myshopify.com','gid1','active','2026-01-01');
    `);
    await db.exec(await readFile("supabase/migrations/20261221135930_hommio_storefront_grant.sql","utf8"));
    const row = async (id=3) => (await db.query(`select storefront_origin as url,storefront_refresh_at<=now() as due,
      storefront_previous->>'origin' as previous from hommio_channel_content where customer_id=${id}`)).rows[0];
    expect(await row(1)).toMatchObject({url:null, previous:"https://old.example"});
    expect(await row(2)).toMatchObject({url:"https://standalone.example"});
    expect(await row()).toBeUndefined();
    const reauth = (date:string) => db.exec(`update customer_shopify_config set installed_at='${date}' where customer_id=3`);
    const save = (date:string) => db.exec(`insert into hommio_channel_content(customer_id,channel,storefront_origin,storefront_shop_domain,storefront_grant_at)
      values(3,'dtc','https://old.example','old.myshopify.com','${date}')
      on conflict(customer_id,channel) do update set storefront_origin=excluded.storefront_origin,
      storefront_shop_domain=excluded.storefront_shop_domain, storefront_grant_at=excluded.storefront_grant_at`);
    await reauth("2026-02-01");
    expect(await row()).toMatchObject({url:null,due:true});
    await save("2026-02-01");
    expect(await row()).toMatchObject({url:"https://old.example",due:false});
    await reauth("2026-03-01");
    expect(await row()).toMatchObject({url:"https://old.example",due:true});
    await expect(save("2026-02-01")).rejects.toThrow(/grant/);
    await db.exec("delete from customer_shopify_config where customer_id=3");
    expect(await row()).toMatchObject({url:null,due:null,previous:"https://old.example"});
    await expect(save("2026-03-01")).rejects.toThrow(/grant/);
    await db.exec("insert into customer_shopify_config values(3,'old.myshopify.com','gid1','active','2026-04-01')");
    expect(await row()).toMatchObject({url:null,due:true});
    await expect(save("2026-03-01")).rejects.toThrow(/grant/);
    await save("2026-04-01");
    await db.exec("update customer_shopify_config set shop_domain='new.myshopify.com',shopify_shop_id='gid2' where customer_id=3");
    expect(await row()).toMatchObject({url:null,due:true});
    await db.exec("update customer_shopify_config set status='revoked' where customer_id=3");
    expect(await row()).toMatchObject({url:null,due:null});
  } finally { await db.close(); }
},15000);
