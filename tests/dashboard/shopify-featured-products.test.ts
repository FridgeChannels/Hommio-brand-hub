import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { expect, it } from "vitest";

const migrations = [
  "20261202141000_hommio_home_publication.sql",
  "20261204062000_hommio_shopify_catalog_sync.sql",
  "20261207160000_hommio_dtc_featured_rules.sql",
  "20261208032000_hommio_shopify_catalog_availability.sql",
];

it("refreshes the featured catalog as Shopify ratings, availability and store bindings change", async () => {
  const db = new PGlite();
  const call = async <T = unknown>(expression: string) => (await db.query<{ value: T }>(`select ${expression} as value`)).rows[0].value;
  try {
    await db.exec(`
      create role anon; create role authenticated; create role service_role;
      create table customer(id bigint primary key);
      create table customer_shopify_config(customer_id bigint primary key,shop_domain text,status text,access_token_ref text,updated_at timestamptz);
      create table hommio_campaign(id uuid);
      create table hommio_product(id uuid primary key default gen_random_uuid(),customer_id bigint,channel text,external_id text,
        title text,tags text[],url text,handle text,vendor text,product_type text,status text,image_url text,price text,
        shopify_sku text,quikr_details text[],quikr_source text,catalog_saved_at timestamptz,unique(customer_id,channel,external_id));
      insert into customer values (1),(2);
      insert into customer_shopify_config values (1,'store.myshopify.com','active','token',now());
      create table hommio_content_block(id uuid,customer_id bigint,owner_type text,owner_id uuid,block_type text,payload jsonb,sort int);
      create table hommio_audience_rule(customer_id bigint,owner_type text,owner_id uuid,kind text,box_id uuid,dimension_key text,value text,operator text);
      create table hommio_dimension_value(customer_id bigint,sn text,dimension_key text,value text);
      create table hommio_dimension_def(key text,filterable boolean,requires text,channels text[]);
      create table hommio_tracking(customer_id bigint,channel text,tag text);
      alter table hommio_campaign add customer_id bigint,add channel text,add status text,add starts_at timestamptz,add ends_at timestamptz;
      create function public.hommio_card_context(text) returns table(customer_id bigint,channel text,box_id uuid,sn text,brand text)
        language sql as $$select 1::bigint,'dtc'::text,null::uuid,$1,'Shop'::text$$;
    `);
    for (const file of migrations) {
      if (file === "20261207160000_hommio_dtc_featured_rules.sql")
        await db.exec("insert into hommio_product_list(customer_id,channel) values (2,'amazon')");
      if (file === "20261208032000_hommio_shopify_catalog_availability.sql") {
        await db.exec(`insert into hommio_product(customer_id,channel,external_id,title,status,quikr_source) values
          (1,'dtc','gid://shopify/Product/5','Already switched stores','active','https://former.myshopify.com/products/old'),
          (1,'dtc','gid://shopify/Product/6','Already unlisted','unlisted','https://store.myshopify.com/products/unlisted')`);
      }
      await db.exec(readFileSync(new URL(`../../supabase/migrations/${file}`, import.meta.url), "utf8"));
    }
    const packMigration = readFileSync(new URL("../../supabase/migrations/20261208070200_hommio_shopify_product_pack_size.sql", import.meta.url), "utf8");
    await db.exec(packMigration.slice(0, packMigration.indexOf("create or replace function public.hommio_for_you_scene")));
    expect(await call("(select count(*)::int from hommio_product where status='archived')")).toBe(2);
    const snapshot = (rating: number | null, archived = false) => [
      { external_id: "gid://shopify/Product/1", title: "A granola", price: "14.00", image_url: "https://shop.example/granola.jpg", status: "active" },
      ...(!archived ? [{ external_id: "gid://shopify/Product/2", title: "B oats", price: "9.00", shopify_rating: rating, shopify_rating_count: rating ? 12 : null, status: "active" }] : []),
      { external_id: "gid://shopify/Product/3", title: "C unavailable", status: "draft" },
    ].map(product => ({ ...product, quikr_source: `https://store.myshopify.com/products/${product.external_id.at(-1)}` }));
    const sync = async (products: ReturnType<typeof snapshot>) => {
      await db.exec("update hommio_shopify_catalog_sync set synced_on = null");
      const job = (await db.query("select * from hommio_claim_shopify_catalog_sync()")).rows[0] as Record<string, string>;
      const applied = await db.query("select hommio_apply_shopify_catalog_sync(1,$1,$2,$3,$4::jsonb) applied",
        [job.shop_domain, job.run_id, job.connection_updated_at, JSON.stringify(products)]);
      expect(applied.rows[0]).toEqual({ applied: true });
    };
    await db.exec(`insert into hommio_product(customer_id,channel,external_id,title,status)
      values (1,'amazon','gid://shopify/Product/1','Another channel','active'),(2,'dtc','gid://shopify/Product/1','Another brand','active')`);
    const shown = async () => (await call<{ products: { title: string }[] }>("hommio_home('TUFT-826-0001')")).products.map(product => product.title);
    const pack = (size: number | null) => snapshot(null).map((product, i) => i === 0 ? { ...product, shopify_pack_size: size } : product);
    const storedPack = () => call("(select shopify_pack_size from hommio_product where title='A granola')");
    await sync(pack(12));
    expect(await storedPack()).toBe(12);
    expect(await call("(select count(*)::int from hommio_product where shopify_pack_size is not null)")).toBe(1);
    await sync(snapshot(null));
    expect(await storedPack()).toBe(12);
    await sync(pack(24));
    expect(await storedPack()).toBe(24);
    expect(await call("(select updated from hommio_read_shopify_catalog_sync(1))")).toBe(1);
    await sync(pack(null));
    expect(await storedPack()).toBeNull();
    expect(await shown()).toEqual(["A granola", "B oats"]);
    expect(await call("hommio_read_dtc_featured(1)")).toEqual({
      rule: "recommended", effectiveRule: "recommended", configured: true, ratingAvailable: false,
    });
    await expect(call("hommio_save_dtc_featured_rule(1,'rating')")).rejects.toThrow(/ratings/i);
    const partial = snapshot(4.7);
    await expect(sync([...partial, { ...partial[0], external_id: "invalid" }])).rejects.toThrow(/invalid product/i);
    expect(await shown()).toEqual(["A granola", "B oats"]);
    await call("hommio_save_dtc_featured_rule(1,'price')");
    expect(await shown()).toEqual(["B oats", "A granola"]);
    await db.exec("update hommio_shopify_catalog_sync set lease_until = now() - interval '1 minute'");
    await sync(snapshot(4.7));
    expect(await call("hommio_read_dtc_featured(1)")).toMatchObject({ rule: "price", ratingAvailable: true });
    await call("hommio_save_dtc_featured_rule(1,'rating')");
    expect(await shown()).toEqual(["B oats", "A granola"]);
    await sync(snapshot(null));
    expect(await call("hommio_read_dtc_featured(1)")).toMatchObject({ rule: "rating", effectiveRule: "recommended", ratingAvailable: false });
    expect(await shown()).toEqual(["A granola", "B oats"]);
    await sync(snapshot(null, true));
    expect(await shown()).toEqual(["A granola"]);
    expect(await call("hommio_read_dtc_featured(2)")).toEqual({
      rule: "recommended", effectiveRule: "recommended", configured: false, ratingAvailable: false,
    });
    expect(await call("has_function_privilege('authenticated','hommio_save_dtc_featured_rule(bigint,text)','execute')")).toBe(false);

    const states = async () => (await db.query<{ title: string; status: string }>(
      "select title, status from hommio_product order by title",
    )).rows;
    const siteProduct = { ...snapshot(null)[0], url: "https://store.example/products/granola" };
    await sync([siteProduct, ...snapshot(null).slice(1)]);
    await sync(snapshot(null).map(product => ({ ...product, url: null })));
    expect.soft(await shown()).toEqual(["B oats"]);
    await db.exec(`insert into hommio_product(customer_id,channel,external_id,title,status,quikr_source,shopify_source_fields)
      values(1,'dtc','gid://shopify/Product/1','A granola','active','https://store.myshopify.com/products/1','{"url":null}')
      on conflict (customer_id,channel,external_id) do update set status=excluded.status, shopify_source_fields=excluded.shopify_source_fields`);
    expect.soft(await states()).toContainEqual({ title: "A granola", status: "archived" });
    await sync([siteProduct, ...snapshot(null).slice(1)]);
    expect(await shown()).toEqual(["A granola", "B oats"]);
    await db.exec(`insert into hommio_product(customer_id,channel,external_id,title,status) values
      (1,'dtc','gid://shopify/Product/4','Legacy deleted item','active'),
      (1,'dtc','manual-item','Manual item','active')`);
    await sync([siteProduct, ...snapshot(null, true).slice(1)]);
    expect.soft(await states()).toContainEqual({ title: "Legacy deleted item", status: "archived" });
    const productId = await call("(select id from hommio_product where title = 'A granola')");
    await db.exec("update hommio_shopify_catalog_sync set synced_on = null");
    const job = (await db.query("select * from hommio_claim_shopify_catalog_sync()")).rows[0] as Record<string, string>;
    await db.exec("update customer_shopify_config set shop_domain='second.myshopify.com', updated_at=clock_timestamp() where customer_id=1");
    expect.soft(await states()).toContainEqual({ title: "A granola", status: "archived" });
    expect.soft(await shown()).toEqual([]);
    expect(await states()).toEqual(expect.arrayContaining([
      { title: "Manual item", status: "active" }, { title: "Another brand", status: "active" },
      { title: "Another channel", status: "active" },
    ]));
    expect((await db.query("select hommio_apply_shopify_catalog_sync(1,$1,$2,$3,$4::jsonb) applied",
      [job.shop_domain, job.run_id, job.connection_updated_at, JSON.stringify(snapshot(null))])).rows).toEqual([{ applied: false }]);
    await expect(db.exec(`insert into hommio_product(customer_id,channel,external_id,title,status,quikr_source)
      values (1,'dtc','gid://shopify/Product/9','Late import','active','https://store.myshopify.com/products/late')`))
      .rejects.toThrow(/store changed/i);
    await db.exec("update customer_shopify_config set shop_domain='store.myshopify.com', updated_at=clock_timestamp() where customer_id=1");
    await db.exec("update hommio_shopify_catalog_sync set lease_until = now() - interval '1 minute'");
    await sync([siteProduct, ...snapshot(null, true).slice(1)]);
    expect(await shown()).toEqual(["A granola"]);
    expect(await call("(select id from hommio_product where title = 'A granola')")).toBe(productId);
  } finally {
    await db.close();
  }
});
