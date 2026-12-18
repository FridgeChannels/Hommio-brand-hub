const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { test } = require('node:test');
const { PGlite } = require('@electric-sql/pglite');

const migration = name => readFileSync(resolve(__dirname, '../../supabase/migrations', name), 'utf8');
const id = value => '00000000-0000-4000-8000-'+String(value).padStart(12,'0');

test('verified Toki activation closes legacy assignments and preserves scoped Shopify usage', async () => {
  const db = new PGlite();
  const claim = (assignment, brand, campaign) =>
    db.query('insert into fc_coupon_assignment values ($1,$2,$3)', [id(assignment),brand,id(campaign)]);
  const redeem = assignment => db.query('insert into fc_coupon_redemption values (7,$1)', [assignment ? id(assignment) : null]);
  const usage = async brand => (await db.query('select * from hommio_shopify_coupon_usage($1) order by coupon_id',[brand])).rows;
  const provider = async () => (await db.query('select provider from hommio_points_provider where customer_id=7')).rows[0].provider;
  const activate = async tiers => {
    await db.exec('set role service_role');
    try {
      await db.query('select hommio_toki_activate_oauth(7,$1,$2,$3,$4,$5)',
        ['demo.myshopify.com','toki-demo','consumed','{"refreshToken":"test-refresh","accessToken":"test-access"}',JSON.stringify(tiers)]);
    } finally {
      await db.exec('reset role');
    }
  };
  try {
    await db.exec(`
      create role anon; create role authenticated; create role service_role;
      create table hommio_points_provider(customer_id bigint primary key,provider text);
      create table hommio_integration(customer_id bigint, provider text, status text, secret_ref text,
        checked_at timestamptz, toki_shop_domain text, toki_provider_shop_id text, toki_redemption_url text,
        toki_reauthorization_required boolean, primary key(customer_id,provider));
      create table customer_shopify_config(customer_id bigint, shop_domain text, status text);
      create table hommio_toki_oauth(customer_id bigint, state_hash text, consumed boolean, shop_domain text,
        valid_until timestamptz, started_at timestamptz, proposed_url text, refresh_owner text, refresh_until timestamptz);
      create table hommio_toki_membership(customer_id bigint, shop_domain text, tier_id text, name text, is_active boolean,
        sort_order integer, benefits jsonb, primary key(customer_id,shop_domain,tier_id));
      create function fc_vault_store_secret(text,text) returns void language plpgsql as $$ begin end $$;
      create function hommio_refresh_toki_catalog(bigint,text,text,timestamptz,timestamptz,jsonb,text,boolean)
        returns void language plpgsql as $$ begin end $$;
      create table fc_coupon_campaign(campaign_id uuid primary key, customer_id bigint, shopify_discount_node_id text);
      create table fc_coupon_assignment(assignment_id uuid primary key, customer_id bigint, campaign_id uuid references fc_coupon_campaign);
      create table fc_coupon_redemption(customer_id bigint, assignment_id uuid references fc_coupon_assignment);
      create table hommio_coupon(id uuid, customer_id bigint, campaign_id uuid, external_id text, channel text, source text);
      grant select,insert on hommio_points_provider to service_role;
      grant select,insert,update on hommio_integration,hommio_toki_oauth,hommio_toki_membership to service_role;
      grant select,update on customer_shopify_config to service_role;
      insert into hommio_points_provider values (7,'hommio'),(8,'hommio');
      insert into customer_shopify_config values (7,'demo.myshopify.com','active'),(8,'other.myshopify.com','active');
      insert into hommio_toki_oauth values (7,'consumed',true,'demo.myshopify.com',now()+interval '1 hour',now(),null,null,null);
      insert into fc_coupon_campaign values
        ('${id(10)}',7,'original'), ('${id(11)}',7,'fallback'), ('${id(12)}',7,'duplicate'),
        ('${id(13)}',7,'duplicate'), ('${id(14)}',7,'amazon'), ('${id(15)}',8,'original');
      insert into hommio_coupon values
        ('${id(20)}',7,'${id(10)}','original','dtc','shopify'), ('${id(21)}',7,null,'fallback','dtc','shopify'),
        ('${id(22)}',7,null,'duplicate','dtc','shopify'), ('${id(23)}',7,null,'unmapped','dtc','shopify'),
        ('${id(24)}',7,'${id(14)}','amazon','amazon','amazon'), ('${id(25)}',8,'${id(15)}','original','dtc','shopify');
    `);
    const oauth = migration('20261205074112_hommio_toki_oauth.sql');
    await db.exec(oauth.slice(oauth.indexOf('create function public.hommio_toki_save_tiers'),oauth.indexOf('-- Only one process may rotate')));
    const activation = migration('20261203125656_hommio_toki_activation_release.sql');
    await db.exec(activation.slice(activation.indexOf('create function public.hommio_activate_toki_catalog'),activation.indexOf('create or replace function public.hommio_toki_identity')));
    await db.exec(migration('20261208031706_hommio_toki_legacy_shopify_coupons.sql'));
    await claim(30,7,10);
    await claim(31,7,10);
    await redeem(30);
    await redeem(30);
    await redeem(null);
    assert.deepEqual(await usage(7),[
      {coupon_id:id(20),issued:2,used:1},{coupon_id:id(21),issued:0,used:0},
    ]);
    assert.deepEqual(await usage(8),[{coupon_id:id(25),issued:0,used:0}]);
    await assert.rejects(activate({}),/Incomplete membership directory/);
    assert.equal(await provider(),'hommio');
    await claim(32,7,10);

    await activate([{tier_id:'tier', name:'Level', is_active:true, sort_order:1, benefits:[]}]);
    assert.equal(await provider(),'toki');
    assert.equal((await db.query('select status from hommio_integration where customer_id=7')).rows[0].status,'ready');
    assert.equal((await db.query('select name from hommio_toki_membership where customer_id=7')).rows[0].name,'Level');
    await assert.rejects(claim(33,7,10),/Toki manages new rewards/);
    await assert.rejects(claim(34,7,11),/Toki manages new rewards/);
    await db.exec('update hommio_integration set toki_reauthorization_required=true where customer_id=7');
    await assert.rejects(claim(35,7,10),/Toki manages new rewards/);
    await db.exec('update hommio_integration set secret_ref=null where customer_id=7');
    await assert.rejects(claim(39,7,10),/Toki manages new rewards/);
    await assert.rejects(db.query("select hommio_select_points_provider(7,'hommio')"),/already activated/);
    await redeem(31);
    await claim(36,7,14);
    await claim(37,8,15);
    assert.deepEqual(await usage(7),[
      {coupon_id:id(20),issued:3,used:2},{coupon_id:id(21),issued:0,used:0},
    ]);
    assert.deepEqual(await usage(8),[{coupon_id:id(25),issued:1,used:0}]);
    await db.exec(`set role service_role;
      select hommio_activate_toki_catalog(8,'test-key','other.myshopify.com','other-shop',now(),'[]',null,false);
      reset role;`);
    await assert.rejects(claim(38,8,15),/Toki manages new rewards/);
    assert.equal((await db.query("select has_function_privilege('authenticated','public.hommio_shopify_coupon_usage(bigint)','execute') as granted")).rows[0].granted,false);
    assert.equal((await db.query("select has_function_privilege('authenticated','public.hommio_select_points_provider(bigint,text)','execute') as granted")).rows[0].granted,false);
  } finally {
    await db.close();
  }
});
