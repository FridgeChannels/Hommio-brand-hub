import { PGlite } from "@electric-sql/pglite";
import { readFile } from "node:fs/promises";
import { expect, it } from "vitest";

it("releases only the confirmed grant, preserves content and restores sign-in only for the original brand and store", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon; create role authenticated; create role service_role;
      create table customer(id bigint primary key);
      insert into customer values(10),(20);
      create table customer_shopify_config(customer_id bigint primary key references customer(id),
        shop_domain text unique not null, shopify_shop_id text, status text, updated_at timestamptz default now(),
        access_token_ref text,shopify_customer_account_client_id text,shopify_customer_account_client_secret_ref text);
      create table credentials(ref text primary key);
      create function fc_vault_delete_secret(text) returns void language sql as 'delete from public.credentials where ref=$1';
      create table hommio_product(customer_id bigint, title text);
      insert into hommio_product values(10,'Saved product');
      insert into credentials values ('SHOPIFY_TOKEN_REF_10'), ('SHOPIFY_TOKEN_REF_20');
      insert into customer_shopify_config values(10,'a.myshopify.com','gid://shopify/Shop/1','active','2026-12-01',
        'SHOPIFY_TOKEN_REF_10','consumer-client','consumer-secret-ref');
    `);
    await db.exec(await readFile("supabase/migrations/20261221121849_hommio_shopify_release.sql","utf8"));
    const scalar = async (sql:string) => (await db.query<{v:unknown}>('select '+sql+' as v')).rows[0].v;
    const release = (brand:number, version:string) =>
      scalar(`hommio_disconnect_shopify(${brand},'a.myshopify.com','SHOPIFY_TOKEN_REF_${brand}','${version}')`);
    expect(await scalar("has_function_privilege('authenticated','hommio_disconnect_shopify(bigint,text,text,timestamptz)','execute')")).toBe(false);
    expect(await release(10,'2026-11-30')).toBe(false);
    expect(await release(20,'2026-12-01')).toBe(false);
    expect(await scalar("(select count(*)::int from credentials)")).toBe(2);
    await db.exec("create or replace function fc_vault_delete_secret(text) returns void language plpgsql as $$begin raise exception 'vault unavailable'; end$$");
    await expect(release(10,'2026-12-01')).rejects.toThrow("vault unavailable");
    expect(await scalar("(select customer_id::int from customer_shopify_config)")).toBe(10);
    await db.exec("create or replace function fc_vault_delete_secret(text) returns void language sql as 'delete from public.credentials where ref=$1'");
    expect(await release(10,'2026-12-01')).toBe(true);
    expect(await release(10,'2026-12-01')).toBe(false);
    expect(await scalar("(select ref from credentials)")).toBe('SHOPIFY_TOKEN_REF_20');
    const claim = (brand:number,id:number) => db.exec(`insert into customer_shopify_config(customer_id,shop_domain,shopify_shop_id,status,access_token_ref,updated_at)
      values(${brand},'a.myshopify.com','gid://shopify/Shop/${id}','active','SHOPIFY_TOKEN_REF_${brand}','2026-12-02')`);
    const client = "(select shopify_customer_account_client_id from customer_shopify_config)";
    await claim(20,1);
    expect(await scalar(client)).toBeNull();
    await expect(claim(10,1)).rejects.toThrow(/unique/);
    expect(await release(20,'2026-12-02')).toBe(true);
    await claim(10,2);
    expect(await scalar(client)).toBeNull();
    expect(await release(10,'2026-12-02')).toBe(true);
    await claim(10,1);
    expect(await scalar(client)).toBe("consumer-client");
    expect(await scalar("(select shopify_customer_account_client_secret_ref from customer_shopify_config)")).toBe("consumer-secret-ref");
    expect(await scalar("(select title from hommio_product where customer_id=10)")).toBe("Saved product");
  } finally { await db.close(); }
}, 20000);
