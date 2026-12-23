import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { expect, it } from "vitest";

it("keeps the latest same-shop import or automatic result, including zero changes, without moving the worker lease",async()=>{
  const db=new PGlite();
  try{
    const schema=readFileSync("supabase/migrations/20261204062000_hommio_shopify_catalog_sync.sql","utf8");
    await db.exec(`
      create role anon; create role authenticated; create role service_role;
      create table customer(id bigint primary key);
      create table customer_shopify_config(customer_id bigint,shop_domain text,status text,updated_at timestamptz);
      insert into customer values (1),(2);
      insert into customer_shopify_config values (1,'Tea.myshopify.com','active','2026-12-01'),(2,'tea.myshopify.com','active','2026-12-01');
      ${schema.slice(schema.indexOf("create table"),schema.indexOf("create function"))}
      insert into hommio_shopify_catalog_sync(customer_id,shop_domain,synced_on,lease_until,finished_at,added)
      values(1,'tea.myshopify.com','2026-12-01','2030-12-01','2026-12-01',20);
    `);
    await db.exec(readFileSync("supabase/migrations/20261222232000_hommio_shopify_import_receipt.sql","utf8"));
    const read=async(id=1)=>(await db.query("select * from hommio_read_shopify_catalog_sync($1)",[id])).rows;
    const record="select hommio_record_shopify_catalog_import(1,'tea.myshopify.com','2026-12-01',3,7)";
    await db.query(record);
    expect(await read()).toMatchObject([{added:3,updated:7,removed:0}]);
    expect(await read(2)).toEqual([]);
    expect((await db.query("select synced_on::text,lease_until::date::text as lease from hommio_shopify_catalog_sync")).rows)
      .toEqual([{synced_on:"2026-12-01",lease:"2030-12-01"}]);
    await db.exec("update hommio_shopify_catalog_sync set finished_at=clock_timestamp()+interval '1 minute',added=0");
    expect(await read()).toMatchObject([{added:0,updated:0,removed:0}]);
    await db.exec("update customer_shopify_config set shop_domain='other.myshopify.com' where customer_id=1");
    expect(await read()).toEqual([]);
    await expect(db.query(record)).rejects.toThrow(/binding/i);
    await db.exec("set role authenticated");
    await expect(db.query(record)).rejects.toThrow(/permission denied/i);
    await expect(read()).rejects.toThrow(/permission denied/i);
  }finally{await db.close();}
},20000);
