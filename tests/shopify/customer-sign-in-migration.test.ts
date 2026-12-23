import { PGlite } from "@electric-sql/pglite";
import { readFile } from "node:fs/promises";
import { it, expect } from "vitest";

it("invalidates old callbacks for every credential or store change and keeps public mode on reconnect", async()=>{
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon; create role authenticated; create role service_role;
      create table customer(id bigint primary key);
      insert into customer values(1);
      create table customer_shopify_config(customer_id bigint primary key, shop_domain text, shopify_shop_id text,
        status text,updated_at timestamptz,access_token_ref text,shopify_customer_account_client_id text,
        shopify_customer_account_client_secret_ref text);
      create function fc_vault_delete_secret(text) returns void language sql as 'select';
      create table hommio_device_oauth(state_hash text primary key);
      insert into customer_shopify_config values(1,'demo','1','active','2026-12-01','admin','client',null);
    `);
    for(const migration of ["20261221121849_hommio_shopify_release","20261222190000_hommio_customer_signin"])
      await db.exec(await readFile("supabase/migrations/"+migration+".sql","utf8"));
    const read=async()=>(await db.query("select * from customer_shopify_config")).rows[0];
    for(const change of ["shop_domain='other'","shopify_shop_id='2'","status='revoked'","status='active'",
      "shopify_customer_account_client_id='second'","shopify_customer_account_client_secret_ref='newref'",
      "shopify_customer_account_client_secret_ref=null,customer_account_type='public'"]){
      const before=await read();
      await db.exec("update customer_shopify_config set customer_account_verified_at=now(),customer_account_verified_callback='test'");
      expect((await read()).customer_account_revision).toBe(before.customer_account_revision);
      await db.exec("update customer_shopify_config set "+change);
      const after=await read();
      expect(after.customer_account_revision).not.toBe(before.customer_account_revision);
      expect(after.customer_account_verified_at).toBeNull();
      expect(after.customer_account_verified_callback).toBeNull();
    }
    const saved=await read();
    await db.exec(`
      select hommio_disconnect_shopify(1,'other','admin','2026-12-01');
      insert into customer_shopify_config(customer_id,shop_domain,shopify_shop_id,status)
      values(1,'other','2','active');
    `);
    const restored=await read();
    expect(restored.customer_account_revision).not.toBe(saved.customer_account_revision);
    expect(restored.customer_account_type).toBe("public");
    expect(restored.shopify_customer_account_client_id).toBe("second");
  } finally { await db.close(); }
},15000);
