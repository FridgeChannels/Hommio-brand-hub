const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { test } = require('node:test');
const { PGlite } = require('@electric-sql/pglite');

function migration(filename) {
  return readFileSync(resolve(__dirname, '../../supabase/migrations', filename), 'utf8');
}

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
