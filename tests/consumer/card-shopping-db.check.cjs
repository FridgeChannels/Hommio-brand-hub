const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { test } = require('node:test');
const { PGlite } = require('@electric-sql/pglite');

function migration(filename) {
  return readFileSync(resolve(__dirname, '../../supabase/migrations', filename), 'utf8');
}

test('DTC shopping recommendations use only satisfied shopping-interest branches and keep legacy campaigns', async () => {
  const db = new PGlite();
  const product = '00000000-0000-4000-8000-000000000001';
  const alternative = '00000000-0000-4000-8000-000000000002';
  const legacy = '00000000-0000-4000-8000-000000000003';
  const groupId = '00000000-0000-4000-8000-000000000004';
  const interest = { filter: 'shopping_list_interest', operator: 'any', values: ['item:oats'] };
  const tap = { filter: 'tap_source', operator: 'is', values: ['nfc'] };
  const impossible = { filter: 'tap_source', operator: 'is', values: ['qr'] };
  const legacyId = '00000000-0000-4000-8000-000000000005';
  const group = (id, filters, exclusions = []) => ({ id: groupId, type: 'custom', filters, exclusions,
    experience: { destinationType: 'product', productId: id } });
  const recommendations = async sn => (await db.query('select id from public.hommio_shopping_recommendations($1)', [sn])).rows.map(row => row.id);
  try {
    await db.exec(`
      create role anon; create role authenticated; create role service_role;
      create table public.hommio_campaign(id uuid default gen_random_uuid() primary key, customer_id bigint,
        channel text, priority integer, status text, starts_at timestamptz, ends_at timestamptz, sn_groups jsonb);
      create table public.hommio_product(id uuid, customer_id bigint, channel text, title text, url text, image_url text, price text, status text);
      create table public.hommio_content_block(customer_id bigint, owner_id uuid, owner_type text, block_type text, payload jsonb);
      create table public.hommio_audience_rule(customer_id bigint, owner_id uuid, owner_type text, kind text, dimension_key text, operator text, value text);
      create table public.hommio_list_item(customer_id bigint, sn text, label text, purchased boolean);
      create function public.hommio_card_context(text) returns table(customer_id bigint,sn text,box_id uuid,channel text)
      language sql as $$ select case when $1='OTHER' then 8 else 7 end, $1, null::uuid, 'dtc'::text $$;
      create function public.hommio_home(text) returns jsonb language sql as $$
        select jsonb_build_object('campaignIds', jsonb_build_array('${legacyId}')) $$;
      create function public.hommio_sn_facts(bigint,text,text) returns jsonb language sql as $$
        select jsonb_build_object('tap_source','["nfc"]'::jsonb,'shopping_list_interest',coalesce(
          (select jsonb_agg('item:' || label) from public.hommio_list_item where customer_id=$1 and sn=$3 and not purchased),'[]')) $$;
      insert into public.hommio_product values
        ('${product}',7,'dtc','Featured oat bar','https://store.example/bar',null,null,'active'),
        ('${alternative}',7,'dtc','Unrelated bar','https://store.example/other',null,null,'active'),
        ('${legacy}',7,'dtc','Legacy bar','https://store.example/legacy',null,null,'active');
      insert into public.hommio_list_item values (7,'MATCH','oats',false),(8,'OTHER','oats',false);
      insert into public.hommio_campaign values ('${legacyId}',7,'dtc',1,'published',now()-interval '1 hour',now()+interval '1 hour',null);
      insert into public.hommio_content_block values (7,'${legacyId}','campaign','hero','{"destinationType":"product","productId":"${legacy}"}');
      insert into public.hommio_audience_rule values (7,'${legacyId}','campaign','dimension','shopping_ingredient','eq','oats');
    `);
    const snAudience = migration('20261204063654_hommio_sn_audience.sql');
    await db.exec(snAudience.slice(snAudience.indexOf('create function public.hommio_sn_matches'), snAudience.indexOf('create function public.hommio_sn_group_match')));
    const batchScope = migration('20261204103352_hommio_audience_batch_scope.sql');
    await db.exec(batchScope.slice(batchScope.indexOf('create function public.hommio_sn_group_match'), batchScope.indexOf('create or replace function public.hommio_sn_validate_groups')));
    await db.exec(migration('20261205055800_hommio_dtc_shopping_campaign_recommendations.sql'));
    for (const [priority, audience] of [
      [5, group(product, [[interest, tap]])],
      [4, group(product, [[interest]])],
      [3, group(alternative, [[interest, impossible], [tap]])],
      [2, group(alternative, [[interest]], [[tap]])],
    ]) {
      const { rows: [campaign] } = await db.query(`insert into public.hommio_campaign(customer_id,channel,priority,status,starts_at,ends_at,sn_groups)
        values (7,'dtc',$1,'published',now()-interval '1 hour',now()+interval '1 hour',$2::jsonb) returning id`, [priority, JSON.stringify([audience])]);
      await db.query(`insert into public.hommio_content_block values (7,$1,'campaign','hero','{}')`, [campaign.id]);
    }
    assert.deepEqual(await recommendations('MATCH'), [product, legacy]);
    assert.deepEqual(await recommendations('OTHER'), []);
    assert.deepEqual(await recommendations('NO-ITEM'), []);
    await db.exec("update public.hommio_list_item set purchased=true where sn='MATCH'");
    assert.deepEqual(await recommendations('MATCH'), []);
  } finally {
    await db.close();
  }
});

test('one registered DTC shopping read preserves brand display, row order, and card ownership', async () => {
  const db = new PGlite();
  const first = '00000000-0000-4000-8000-000000000001';
  const second = '00000000-0000-4000-8000-000000000002';
  const read = async sn => (await db.query('select public.hommio_card_shopping_list($1) as payload', [sn])).rows[0].payload;
  try {
    await db.exec(`
      create role service_role;
      create role anon;
      create role authenticated;
      create table public.customer (id bigint primary key, status int, nickname text);
      create table public.magnet (id bigint primary key, customer_id bigint, sn text);
      create table public.magnet_brand_param (id bigint primary key, customer_id bigint, magnet_id bigint,
        magnet_sn text, brand_name text, primary_color text, secondary_color text);
      create table public.hommio_card (sn text primary key, customer_id bigint, box_id uuid);
      create table public.hommio_box (id uuid primary key, customer_id bigint, order_id bigint);
      create table public.hommio_order_channel (order_id bigint, customer_id bigint, channel text);
      create table public.hommio_list_item (id uuid, sn text, customer_id bigint,
        label text, purchased boolean, revision int, created_at timestamptz);
      create table public.hommio_channel_content (customer_id bigint, channel text, storefront_origin text, storefront_shop_domain text);
      create table public.hommio_tracking (customer_id bigint, channel text, tag text);
      create table public.customer_shopify_config (customer_id bigint, shop_domain text, status text);
      create function public.hommio_amazon_catalog_offers(bigint) returns jsonb language sql as $$ select null::jsonb $$;
      insert into public.customer values (7,3,'Registration Name'),(8,3,'Other Brand');
      insert into public.magnet_brand_param values (1,7,null,null,' Published Brand ','#fff','#333');
      insert into public.hommio_tracking values (7,'dtc','utm_source=fixture');
      insert into public.hommio_box values ('${first}',7,51),('${second}',8,52);
      insert into public.hommio_order_channel values (51,7,'dtc'),(52,8,'dtc');
      insert into public.magnet values (1,7,'QA-DTC-CARD'),(2,7,'QA-EMPTY'),(3,8,'QA-OWNER-MISMATCH'),(4,8,'QA-OTHER');
      insert into public.hommio_card values ('QA-DTC-CARD',7,'${first}'),('QA-EMPTY',7,'${first}'),
        ('QA-OWNER-MISMATCH',7,'${first}'),('QA-OTHER',8,'${second}');
      insert into public.hommio_list_item values
        ('${second}','QA-DTC-CARD',7,'Tea',true,3,'2026-12-05 01:00+00'),
        ('${first}','QA-DTC-CARD',7,'Coffee',false,1,'2026-12-05 01:00+00'),
        (gen_random_uuid(),'QA-DTC-CARD',8,'Unrelated brand',false,1,'2026-12-05 00:00+00'),
        (gen_random_uuid(),'QA-OTHER',8,'Other list',false,1,'2026-12-05 00:00+00');
      grant select on all tables in schema public to service_role;
    `);
    const context = migration('20261202140000_hommio_device_sessions.sql');
    await db.exec(context.slice(context.indexOf('create function public.hommio_card_context'), context.indexOf('alter table public.hommio_list_item')));
    const presentation = migration('20261204114745_hommio_for_you_presentation.sql');
    await db.exec(presentation.slice(0, presentation.indexOf('create function public.hommio_profile_for_you_read')));
    await db.exec(migration('20261205054000_hommio_card_shopping_list.sql'));
    await db.exec('set role service_role');
    assert.deepEqual(await read('QA-DTC-CARD'), {
      sn: 'QA-DTC-CARD', brand: 'Published Brand', channel: 'dtc', outboundPolicy: 1, detailsDeferred: true,
      items: [
        { id: first, label: 'Coffee', purchased: false, revision: 1 },
        { id: second, label: 'Tea', purchased: true, revision: 3 },
      ],
    });
    assert.deepEqual((await read('QA-EMPTY')).items, []);
    assert.equal((await read('QA-OTHER')).brand, 'Other Brand');
    assert.equal((await read('QA-OTHER')).items[0].label, 'Other list');
    assert.equal(await read('QA-UNREGISTERED'), null);
    assert.equal(await read('QA-OWNER-MISMATCH'), null);
    await db.exec('reset role');
    const { rows: [access] } = await db.query(`select
      has_function_privilege('anon','public.hommio_card_shopping_list(text)','execute') as anon,
      has_function_privilege('authenticated','public.hommio_card_shopping_list(text)','execute') as authenticated`);
    assert.deepEqual(access, { anon: false, authenticated: false });
  } finally {
    await db.close();
  }
});

test('a kitchen batch stores amounts and order, rejects stale edits and rolls back all rows on error', async () => {
  const db = new PGlite();
  const milk = '00000000-0000-4000-8000-000000000001';
  const oats = '00000000-0000-4000-8000-000000000002';
  const missing = '00000000-0000-4000-8000-000000000003';
  const operation = '00000000-0000-4000-8000-000000000004';
  const kitchen = { manual: '', addedOrder: 1, sources: [{ recipe: 'oats', slot: 'milk', value: 2, unit: 'cup' }] };
  const batch = (id, expected, changes) => db.query(
    "select public.hommio_edit_kitchen_batch(7, 'QA-DTC-CARD', $1, $2, $3, false, null, null, null)",
    [id, JSON.stringify(expected), JSON.stringify(changes)],
  );
  try {
    await db.exec(`
      create role service_role;
      create role anon;
      create role authenticated;
      create table public.hommio_card (sn text primary key, customer_id bigint, unique(customer_id,sn));
      create table public.hommio_list_item (id uuid primary key, sn text, customer_id bigint,
        label text, purchased boolean default false, revision int default 1, created_at timestamptz default now());
      create table public.hommio_dimension_value (customer_id bigint, sn text, dimension_key text, value text);
      create function public.hommio_card_context(text) returns table(sn text, customer_id bigint, channel text, brand text)
      language sql as $$ select c.sn,c.customer_id,'dtc'::text,'QA'::text from public.hommio_card c where c.sn=$1 $$;
      create function public.hommio_for_you_presentation(bigint,text) returns jsonb language sql as $$ select '{}'::jsonb $$;
      create function public.hommio_toki_card_action(text,text,text,text,jsonb) returns jsonb
      language sql as $$ select '{"awards":[]}'::jsonb $$;
      insert into public.hommio_card values ('QA-DTC-CARD', 7),('QA-OTHER',7);
      insert into public.hommio_list_item(id,sn,customer_id,label) values ('${milk}','QA-DTC-CARD',7,'Milk');
    `);
    const context = migration('20261202140000_hommio_device_sessions.sql');
    await db.exec(context.slice(context.indexOf('create table public.hommio_list_operation')));
    await db.exec(migration('20261205054000_hommio_card_shopping_list.sql'));
    await db.exec(migration('20261205055600_hommio_card_kitchen.sql'));

    const add = { action: 'add', id: oats, label: 'Rolled oats', kitchen: { ...kitchen, addedOrder: 2 } };
    const edit = { action: 'edit', id: milk, revision: 1, label: 'Milk', purchased: false, kitchen };
    await batch(operation, { [milk]: 1 }, [edit, add]);
    await batch(operation, { [milk]: 1 }, [edit, add]);
    await assert.rejects(batch(missing, { [milk]: 1 }, []), { code: '40001' });
    await assert.rejects(batch(missing, { [milk]: 2, [oats]: 1 }, [
      { ...edit, revision: 2, label: 'Cream' }, { action: 'remove', id: missing, revision: 1 },
    ]), { code: '40001' });

    const { rows: [{ state }] } = await db.query("select public.hommio_card_shopping_list('QA-DTC-CARD') state");
    assert.equal(state.kitchenVersion, 1);
    assert.equal(state.items.length, 2);
    assert.deepEqual(state.items.find(row => row.id === milk), { id: milk, label: 'Milk', purchased: false, revision: 2, kitchen });
    assert.equal(state.items.find(row => row.id === oats).kitchen.addedOrder, 2);
    const { rows: [{ state: other }] } = await db.query("select public.hommio_card_shopping_list('QA-OTHER') state");
    assert.deepEqual(other.items, []);
  } finally {
    await db.close();
  }
});

test('the combined card reads return scoped appearance and preserve issued Toki coupons', async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role service_role;
      create role anon;
      create role authenticated;
      create table public.hommio_card(sn text, customer_id bigint, magnet_id bigint);
      create table public.hommio_list_item(id bigint, customer_id bigint, sn text,
        label text, purchased boolean, revision int, created_at timestamptz, kitchen jsonb);
      create table public.hommio_point_ledger(customer_id bigint, sn text, points int);
      create table public.customer_shopify_config(customer_id bigint, shop_domain text, shopify_shop_id text, status text);
      create table public.fc_coupon_assignment(assignment_id bigint, campaign_id bigint, coupon_code_id bigint, customer_id bigint, magnet_id bigint);
      create table public.fc_coupon_campaign(campaign_id bigint, customer_id bigint, name text, status text,
        starts_at timestamptz, ends_at timestamptz, shopify_discount_node_id text);
      create table public.fc_coupon_code(coupon_code_id bigint, customer_id bigint, campaign_id bigint, code text,
        status text, usage_mode text, expires_at timestamptz);
      create table public.fc_coupon_redemption(assignment_id bigint, customer_id bigint);
      insert into public.hommio_card values ('TUFT',7,1), ('OTHER',8,2), ('AMAZON',9,3);
      insert into public.hommio_list_item values
        (1,7,'TUFT','For Tuft',false,1,now(),null), (2,8,'TUFT','Wrong owner',false,1,now(),null);
      insert into public.hommio_point_ledger values (7,'TUFT',100), (8,'OTHER',24);
      insert into public.fc_coupon_assignment values (1,1,1,7,1), (2,2,2,8,1);
      insert into public.fc_coupon_campaign values (1,7,'Legacy coupon','active',null,null,null),
        (2,8,'Wrong coupon','active',null,null,null);
      insert into public.fc_coupon_code values (1,7,1,'READY','assigned','unique',null), (2,8,2,'OTHER','assigned','unique',null);
      insert into public.fc_coupon_redemption values (1,8);
      create function public.hommio_card_context(text) returns table(sn text, customer_id bigint, channel text, brand text)
      language sql stable as $$ select c.sn,c.customer_id,case when c.sn='AMAZON' then 'amazon' else 'dtc' end,'Default'
        from public.hommio_card c where c.sn=$1 $$;
      create function public.hommio_card_program_context(text) returns table(sn text, customer_id bigint, channel text, brand text, toki boolean, tier_targeted boolean)
      language sql stable as $$ select c.*, c.customer_id=7, false from public.hommio_card_context($1) c $$;
      create function public.hommio_brand_appearance(bigint) returns jsonb language sql stable as $$
        select case when $1=7 then '{"name":"Saved Tuft","primaryColor":"#4FE9EB","secondaryColor":"#F5F4F5"}'::jsonb end $$;
      create function public.hommio_for_you_presentation(bigint,text) returns jsonb language sql stable as $$
        select jsonb_build_object('appearance',public.hommio_brand_appearance($1)) $$;
      create function public.hommio_toki_earning_shop(bigint) returns text language sql stable as $$
        select case when $1=7 then 'shop.myshopify.com' end $$;
      create function public.hommio_card_coupon_offers(bigint,text) returns table(id text) language sql stable as $$
        select 'offer' where $1=8 $$;
      grant select on all tables in schema public to service_role;
    `);
    await db.exec(migration('20261205054000_hommio_card_shopping_list.sql'));
    await db.exec(migration('20261207170000_hommio_wallet_brand_appearance.sql'));
    await db.exec('revoke execute on function public.hommio_card_wallet_read(text) from public; grant execute on function public.hommio_card_wallet_read(text) to service_role;');

    async function read(sn) {
      const { rows: [row] } = await db.query(`select public.hommio_card_shopping_list($1) as list,
        public.hommio_card_wallet_read($1) as records`, [sn]);
      return row;
    }
    const original = await read('TUFT');
    assert.equal(original.list.appearance, undefined);
    assert.equal(original.records.tokiWallet, undefined);
    await db.exec('alter table public.hommio_list_item add column if not exists kitchen jsonb');
    await db.exec(migration('20261208070100_hommio_consumer_first_read_appearance.sql'));
    await db.exec('set role service_role');
    const tuft = await read('TUFT');
    assert.deepEqual(tuft.list.appearance, { name: 'Saved Tuft', primaryColor: '#4FE9EB', secondaryColor: '#F5F4F5' });
    assert.deepEqual(tuft.list.items.map(item => item.label), ['For Tuft']);
    assert.equal(tuft.records.wallet, undefined);
    assert.equal(tuft.records.tokiWallet.tokiReady, true);
    assert.equal(tuft.records.tokiWallet.points, null);
    assert.deepEqual(tuft.records.tokiWallet.offers, []);
    assert.deepEqual(tuft.records.tokiWallet.assignments.map(row => [row.ticket.code, row.redemptions]), [['READY', []]]);
    const other = await read('OTHER');
    assert.equal(other.list.appearance, null);
    assert.equal(other.records.wallet.points, 24);
    assert.equal(other.records.tokiWallet, undefined);
    assert.deepEqual((await read('AMAZON')).list, { channel: 'amazon' });
    assert.deepEqual(await read('UNKNOWN'), { list: null, records: null });
    await db.exec('reset role');
    const { rows: [scope] } = await db.query(`select
      has_function_privilege('anon','public.hommio_card_shopping_list(text)','execute') as list,
      has_function_privilege('anon','public.hommio_card_wallet_read(text)','execute') as wallet`);
    assert.deepEqual(scope, { list: false, wallet: false });

    await db.exec(`
      create table public.hommio_community_setting(customer_id bigint, channel text, enabled boolean, sync_enabled boolean);
      create table public.hommio_product(id uuid, customer_id bigint, channel text, title text, url text, image_url text, price text, tags text[]);
      create table public.hommio_community_post(id uuid default gen_random_uuid(), customer_id bigint, channel text,
        title text, body text, author text, source text, source_url text, image_url text, posted_at timestamptz, rating int,
        topics text[] default '{}', product_id uuid, kind text, discovery_run_id uuid, published_at timestamptz,
        author_display_name text, author_avatar_url text);
      create table public.hommio_quikr_link(customer_id bigint, channel text, shortcut text, title text);
      create function public.hommio_storefront_home(text) returns jsonb language sql stable as $$
        select '{"products":[],"banners":[]}'::jsonb $$;
      insert into hommio_community_setting values (7,'dtc',false,true),(7,'amazon',true,true),(8,'dtc',true,true),(9,'amazon',true,true);
      insert into hommio_community_post(customer_id,channel,body,source,kind,discovery_run_id,published_at) values
        (7,'dtc','Published DTC story','instagram','post',gen_random_uuid(),now()),
        (8,'dtc','Unpublished DTC story','instagram','post',gen_random_uuid(),null);
      insert into hommio_product values ('00000000-0000-4000-8000-000000000001',9,'amazon','Amazon product',null,null,null,'{}');
      insert into hommio_community_post(customer_id,channel,body,source,kind,rating,product_id) values
        (9,'amazon','Positive review','amazon_review','review',5,'00000000-0000-4000-8000-000000000001');
      grant select on all tables in schema public to service_role;
    `);
    await db.exec(migration('20261207121339_hommio_community_youtube_thumbnails.sql'));
    await db.exec('grant select on public.hommio_visible_community_post to service_role');
    await db.exec(migration('20261222112000_hommio_card_community_availability.sql'));
    const availability = async sn => (await db.query(`select
      hommio_card_home_read($1)->'communityAvailable' as home,
      hommio_card_wallet_read($1)->'communityAvailable' as wallet,
      hommio_card_quikr_menu($1)->'communityAvailable' as quikr,
      hommio_card_shopping_list($1)->'communityAvailable' as list`,[sn])).rows[0];
    const all = value => ({home:value,wallet:value,quikr:value,list:value});
    await db.exec('set role service_role');
    assert.deepEqual(await availability('TUFT'),all(false));
    assert.deepEqual(await availability('OTHER'),all(false));
    assert.deepEqual(await availability('AMAZON'),{home:true,wallet:true,quikr:true,list:null});
    await db.exec('reset role');
    await db.exec("update hommio_community_setting set enabled=true where customer_id=7 and channel='dtc'");
    assert.deepEqual(await availability('TUFT'),all(true));
    assert.deepEqual(await availability('OTHER'),all(false));
    await db.exec("update hommio_community_setting set sync_enabled=false where customer_id=7 and channel='dtc'");
    assert.deepEqual(await availability('TUFT'),all(true));
    await db.exec("update hommio_community_post set published_at=null where customer_id=7 and channel='dtc'");
    assert.deepEqual(await availability('TUFT'),all(false));
    const privilege = await db.query("select has_function_privilege('anon','hommio_community_available(bigint,text)','execute') as anon, has_function_privilege('service_role','hommio_community_available(bigint,text)','execute') as service");
    assert.deepEqual(privilege.rows[0],{anon:false,service:true});
  } finally {
    await db.close();
  }
});
