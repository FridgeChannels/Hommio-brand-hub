import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { expect, it } from "vitest";

const migrations = [
  "20261205074107_hommio_brand_identity.sql",
  "20261208070000_hommio_brand_identity_shopify_url.sql",
];

it("uses the same active Shopify URL for shared appearance, preview, wallet, and Quikr", async () => {
  const db = new PGlite();
  const query = async (sql: string) => (await db.query<{ value: unknown }>(`select ${sql} as value`)).rows[0]?.value;
  try {
    await db.exec(`
      create role anon; create role authenticated; create role service_role;
      create table customer(id bigint primary key, status int, nickname text);
      create table magnet(id bigint, customer_id bigint, sn text);
      create table hommio_card(sn text, customer_id bigint, box_id uuid, preview_channel text);
      create table hommio_box(id uuid, customer_id bigint, order_id bigint);
      create table hommio_order_channel(order_id bigint, customer_id bigint, channel text);
      create table magnet_brand_param(id bigint, customer_id bigint, magnet_id bigint, magnet_sn text,
        brand_name text, brand_logo text, brand_wordmark_url text, website text, primary_color text, secondary_color text);
      create table hommio_brand_setting(customer_id bigint primary key, wallet_logo_url text, wallet_shop_url text);
      create table customer_shopify_config(customer_id bigint primary key, shop_domain text, status text);
      create table hommio_channel_content(customer_id bigint, channel text, storefront_origin text, storefront_shop_domain text);
      create table hommio_tracking(customer_id bigint, channel text, tag text);
      create table hommio_quikr_link(customer_id bigint, channel text, shortcut text, title text);
      create function hommio_amazon_catalog_offers(bigint) returns jsonb language sql as $$ select '{}'::jsonb $$;
      create function hommio_card_context(text) returns table(customer_id bigint,sn text,box_id uuid,channel text,brand text)
        language sql as $$ select 1::bigint,$1,null::uuid,'dtc'::text,'Account nickname'::text $$;
      insert into customer values (1,1,'Account nickname'),(2,3,'Peer account'),(3,1,'Third'),(4,3,'Fourth'),(5,1,'Fifth');
      insert into magnet values (1,1,'1'),(2,1,'AMAZON'),(3,2,'PEER');
      insert into hommio_box values ('00000000-0000-4000-8000-000000000001',1,1),('00000000-0000-4000-8000-000000000002',1,2);
      insert into hommio_order_channel values (1,1,'dtc'),(2,1,'amazon');
      insert into hommio_card values ('1',1,'00000000-0000-4000-8000-000000000001',null),('AMAZON',1,'00000000-0000-4000-8000-000000000002',null),('PEER',2,null,'dtc');
      insert into magnet_brand_param(id, customer_id, brand_name, website)
        values (10, 2, 'Peer brand', 'https://peer-old.example/'), (20, 4, 'Legacy brand', 'https://retired.example/');
      insert into customer_shopify_config values (1, 'Main-Shop.myshopify.com', 'active'),
        (2, 'peer-shop.myshopify.com', 'active'), (3, 'only-shop.myshopify.com', 'active');
      insert into hommio_channel_content values (1, 'dtc', 'https://custom.example', 'storefront-only.myshopify.com');
    `);
    for (const file of migrations) {
      await db.exec(readFileSync(new URL(`../../supabase/migrations/${file}`, import.meta.url), "utf8"));
    }
    await db.exec(readFileSync(new URL("../../supabase/migrations/20261223081100_hommio_brand_display_name.sql", import.meta.url), "utf8"));
    await db.exec(`insert into hommio_brand_setting(customer_id, brand_name, website_url, primary_color)
      values (1, 'Saved brand', 'https://old.example/', '#123456');`);
    const appearance = { name: "Saved brand", primaryColor: "#123456", websiteUrl: "https://main-shop.myshopify.com/" };
    expect(await query("hommio_brand_appearance(1)")).toEqual(appearance);
    expect(await query("hommio_brand_display_name(1)")).toBe("Saved brand");
    expect(await query("hommio_brand_display_name(2)")).toBe("Brand");
    expect(await query("(select brand from hommio_card_context('1'))")).toBe("Saved brand");
    expect(await query("(select brand from hommio_card_context('AMAZON'))")).toBe("Saved brand");
    expect(await query("(select brand from hommio_card_context('PEER'))")).toBe("Brand");
    for (const channel of ["dtc", "amazon"]) {
      expect(await query(`hommio_for_you_presentation(1, '${channel}')->'appearance'`)).toEqual(appearance);
    }
    expect(await query("hommio_wallet_brand_settings(1)->'appearance'")).toEqual(appearance);
    expect(await query("hommio_card_quikr_menu('1')->'appearance'")).toEqual(appearance);
    expect(await query("hommio_brand_appearance(2)")).toEqual({ websiteUrl: "https://peer-shop.myshopify.com/" });
    expect(await query("hommio_brand_appearance(3)")).toEqual({ websiteUrl: "https://only-shop.myshopify.com/" });
    expect(await query("hommio_brand_appearance(4)")).toBeNull();
    expect(await query("hommio_brand_appearance(5)")).toBeNull();

    await db.exec("update customer_shopify_config set shop_domain='new-shop.myshopify.com' where customer_id=1");
    expect(await query("hommio_brand_appearance(1)->>'websiteUrl'")).toBe("https://new-shop.myshopify.com/");
    await db.exec("update customer_shopify_config set status='disabled' where customer_id=1");
    expect(await query("hommio_brand_appearance(1)")).toEqual({ name: "Saved brand", primaryColor: "#123456" });
    await db.exec("update customer_shopify_config set status='active', shop_domain='invalid.myshopify.com/elsewhere' where customer_id=1");
    expect(await query("hommio_brand_appearance(1)->>'websiteUrl'")).toBeNull();
    await db.exec("update hommio_brand_setting set brand_name='Renamed brand' where customer_id=1");
    expect(await query("hommio_card_quikr_menu('1')->>'brand'")).toBe("Renamed brand");
    expect(await query("(select brand from hommio_card_context('AMAZON'))")).toBe("Renamed brand");
    expect(await query("(select nickname from customer where id=1)")).toBe("Account nickname");
    expect(await query("(select brand from hommio_card_context('PEER'))")).toBe("Brand");
    expect(await query("has_function_privilege('authenticated','hommio_brand_appearance(bigint)','execute')")).toBe(false);
    expect(await query("has_function_privilege('service_role','hommio_brand_appearance(bigint)','execute')")).toBe(true);
    expect(await query("has_function_privilege('authenticated','hommio_brand_display_name(bigint)','execute')")).toBe(false);
  } finally {
    await db.close();
  }
});
