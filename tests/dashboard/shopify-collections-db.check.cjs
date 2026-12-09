const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { PGlite } = require('@electric-sql/pglite');

test('collection settings and merchant-scoped members survive rule changes, refresh and disconnection', async t => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create table public.customer(id bigint primary key);
    create table public.customer_shopify_config(customer_id bigint primary key, shop_domain text, status text, updated_at timestamptz);
    create table public.hommio_product(id uuid primary key, customer_id bigint, channel text, external_id text,
      quikr_source text, status text, title text, price text, image_url text, url text, shopify_pack_size integer);
    create function public.hommio_read_dtc_featured(bigint) returns jsonb language sql
      as 'select ''{"rule":"recommended","ratingAvailable":false}''::jsonb';
    create function public.hommio_save_dtc_featured_rule(bigint,text) returns jsonb language sql
      as 'select jsonb_build_object(''rule'', $2)';
    create function public.hommio_apply_shopify_catalog_sync(bigint,text,uuid,timestamptz,jsonb) returns boolean language sql
      as 'select true';
    insert into customer values(826),(824);
    insert into customer_shopify_config values (826,'qa.myshopify.com','active','2026-12-09'),(824,'other.myshopify.com','active','2026-12-09');
    insert into hommio_product values
      ('00000000-0000-0000-0000-000000000001',826,'dtc','gid://shopify/Product/1','https://qa.myshopify.com/products/a','active','Cherry','14.99','https://qa.myshopify.com/cherry.png','https://qa.myshopify.com/products/a',6),
      ('00000000-0000-0000-0000-000000000002',826,'dtc','gid://shopify/Product/2','https://qa.myshopify.com/products/b','active','Blueberry','21.99',null,null,9),
      ('00000000-0000-0000-0000-000000000003',826,'dtc','gid://shopify/Product/3','https://other.myshopify.com/products/c','active','Old store',null,null,null,null),
      ('00000000-0000-0000-0000-000000000004',824,'dtc','gid://shopify/Product/1','https://other.myshopify.com/products/a','active','Other brand',null,null,null,null),
      ('00000000-0000-0000-0000-000000000005',826,'amazon','gid://shopify/Product/4','https://qa.myshopify.com/products/d','active','Amazon item',null,null,null,null);
  `);
  const migration = fs.readFileSync('supabase/migrations/20261209053004_hommio_shopify_collections.sql','utf8');
  await db.exec(migration.slice(0, migration.indexOf('create or replace function public.hommio_for_you_scene')));
  const value = async (sql, args = []) => (await db.query(sql, args)).rows[0].value;
  const settings = (id = 826) => value('select hommio_read_dtc_collection_settings($1) value', [id]);
  const read = (id = 826) => value('select hommio_read_for_you_collection_groups($1) value', [id]);
  const save = (groups, expectedRevision = null) => value(
    'select hommio_save_dtc_collections(826,$1,$2,$3,$4) value',
    ['qa.myshopify.com','2026-12-09',JSON.stringify(groups),expectedRevision]);
  const gid = id => 'gid://shopify/Collection/' + id;
  const pids = (...ids) => ids.map(id => 'gid://shopify/Product/' + id);
  const groups = [
    { id:gid(9), title:'Featured', label:'Seasonal picks', enabled:true, productIds:pids(2,3,1,4) },
    { id:gid(6), title:'6-Packs', label:null, enabled:true, productIds:pids(1) },
    { id:gid(5), title:'Hidden', label:null, enabled:false, productIds:pids(2) },
    { id:gid(4), title:'Missing local product', label:null, enabled:true, productIds:pids(7) },
  ];
  const saved = await save(groups);
  assert.equal(saved.source,'collections');
  assert.equal((await settings()).collections[0].label,'Seasonal picks');
  assert.deepEqual((await read()).map(group => [group.title, group.products.map(p => p.title)]),
    [['Seasonal picks',['Blueberry','Cherry']],['6-Packs',['Cherry']]]);
  assert.equal((await read())[0].products[1].packSize,6);
  assert.equal(await read(824),null);
  assert.deepEqual((await settings(824)).collections,[]);
  await assert.rejects(save(groups));
  await value("select hommio_save_dtc_legacy_source(826,'price',$1) value",[saved.revision]);
  assert.equal(await read(),null);
  assert.equal((await settings()).collections.length,4);

  const reenabled = await save(groups,(await settings()).revision);
  const refresh = groups.map(({ id, title, productIds },index) => ({
    id, title:index === 0 ? null : index === 1 ? 'Six-Pack' : title,
    productIds:index === 0 ? [] : productIds,
  }));
  await value("select hommio_apply_shopify_catalog_and_collections(826,'qa.myshopify.com',gen_random_uuid(),'2026-12-09','[]',$1,$2) value",
    [JSON.stringify(refresh),reenabled.revision]);
  assert.deepEqual((await read()).map(group => group.title),['Six-Pack']);
  assert.equal((await settings()).collections[0].title,null);
  await db.exec("update customer_shopify_config set status='inactive' where customer_id=826");
  assert.equal(await read(),null);
  assert.deepEqual((await settings()).collections,[]);

  // Three verified collection snapshots from the VOLTERRA test store.
  await db.exec("update customer_shopify_config set status='active' where customer_id=826");
  const volterra = [
    {
      "id": "gid://shopify/Collection/502312763669",
      "title": "VOLTERRA Featured Flavors",
      "productIds": [
        "gid://shopify/Product/9689483215125",
        "gid://shopify/Product/9689483280661",
        "gid://shopify/Product/9689483149589",
        "gid://shopify/Product/9689483313429"
      ]
    },
    {
      "id": "gid://shopify/Collection/502312796437",
      "title": "VOLTERRA 6-Packs",
      "productIds": [
        "gid://shopify/Product/9689483215125",
        "gid://shopify/Product/9689483444501",
        "gid://shopify/Product/9689483346197",
        "gid://shopify/Product/9689483510037",
        "gid://shopify/Product/9689483378965"
      ]
    },
    {
      "id": "gid://shopify/Collection/502312829205",
      "title": "VOLTERRA 9-Packs",
      "productIds": [
        "gid://shopify/Product/9689483477269",
        "gid://shopify/Product/9689483575573",
        "gid://shopify/Product/9689483313429",
        "gid://shopify/Product/9689483149589",
        "gid://shopify/Product/9689483280661"
      ]
    }
  ];
  await db.query(`
    insert into hommio_product(id,customer_id,channel,external_id,quikr_source,status,title)
    select gen_random_uuid(),826,'dtc',gid,'https://qa.myshopify.com/products/' || split_part(gid,'/',5),'active',gid
    from unnest($1::text[]) gid
  `, [[...new Set(volterra.flatMap(collection => collection.productIds))]]);
  const published = await save(volterra.map(group => ({ ...group, enabled:true, label:null })), reenabled.revision);
  const visible = await read();
  assert.deepEqual(visible.map(group => group.products.length),[4,5,5]);
  assert.deepEqual(visible.map(group => group.products.map(product => product.title)),volterra.map(group => group.productIds));
  assert.equal(visible[0].products[0].id,visible[1].products[0].id);
  assert.equal(visible[0].products[1].id,visible[2].products[4].id);
  await save(volterra.map((group,index) => ({ ...group, enabled:index !== 1, label:index === 2 ? 'Nine-pack favorites' : null })).reverse(),published.revision);
  assert.deepEqual((await read()).map(group => group.title),['Nine-pack favorites','VOLTERRA Featured Flavors']);

  const singleFile = fs.readdirSync('supabase/migrations').find(name => name.endsWith('_hommio_for_you_single_collection.sql'));
  const single = fs.readFileSync('supabase/migrations/' + singleFile, 'utf8');
  await db.exec(single.slice(0, single.indexOf('create or replace function public.hommio_for_you_scene')));
  assert.deepEqual((await read()).map(group => group.title),['VOLTERRA 9-Packs']);
  assert.equal((await read())[0].products.length,5);

  const choose = (id, revision) => value('select hommio_choose_dtc_collection(826,$1,$2) value',[id,revision]);
  const beforeChoice = await settings();
  const six = await choose(volterra[1].id,beforeChoice.revision);
  assert.deepEqual(six.collections.filter(group => group.enabled).map(group => group.id),[volterra[1].id]);
  assert.deepEqual((await read())[0].products.map(p => p.title),volterra[1].productIds);
  await assert.rejects(choose(volterra[0].id,beforeChoice.revision), { code:'40001' });
  await assert.rejects(choose(gid(99),six.revision), { code:'P0002' });
  await assert.rejects(value('select hommio_choose_dtc_collection(824,$1,null) value',[volterra[1].id]), { code:'P0002' });

  const fresh = { id:gid(99), title:'Live selection', productIds:pids(2,1) };
  const chooseFresh = (shop, updatedAt) => value('select hommio_choose_dtc_collection(826,$1,$2,$3,$4,$5) value',
    [fresh.id,six.revision,JSON.stringify(fresh),shop,updatedAt]);
  await assert.rejects(chooseFresh('other.myshopify.com','2026-12-09'), { code:'40001' });
  await assert.rejects(chooseFresh('qa.myshopify.com','2026-12-08'), { code:'40001' });
  await chooseFresh('qa.myshopify.com','2026-12-09');
  assert.deepEqual((await read())[0].products.map(p => p.title),['Blueberry','Cherry']);

  const pickerFile = fs.readdirSync('supabase/migrations').find(name => name.endsWith('_hommio_for_you_shopify_only_picker.sql'));
  await db.exec(fs.readFileSync('supabase/migrations/' + pickerFile, 'utf8'));
  const empty = { id:gid(51), title:'Empty', enabled:false, productIds:[] };
  const mock = { id:gid(52), title:'Demo (Mock)', enabled:true, productIds:pids(1) };
  const wrongShop = { id:gid(53), title:'Previous store product', enabled:false, productIds:pids(3) };
  const current = await save([mock, empty, wrongShop, {...fresh,enabled:false}],(await settings()).revision);
  const picker = id => value('select hommio_read_dtc_collection_picker($1) value',[id]);
  assert.deepEqual((await picker(826)).collections,[{id:fresh.id,title:fresh.title}]);
  assert.equal((await picker(826)).selectedId,null);
  assert.deepEqual((await picker(824)).collections,[]);
  assert.deepEqual((await read())[0].products,[]);
  for (const group of [empty,mock,wrongShop]) {
    await assert.rejects(choose(group.id,current.revision), { code:'23514' });
  }
  const usable = await choose(fresh.id,current.revision);
  assert.deepEqual(usable.collections,[{ id:fresh.id,title:fresh.title }]);
  assert.equal(usable.selectedId,fresh.id);
  assert.deepEqual((await read())[0].products.map(p => p.title),['Blueberry','Cherry']);
  const exclusionFile = fs.readdirSync('supabase/migrations').find(name => name.endsWith('_hommio_for_you_collection_exclusion.sql'));
  await db.exec(fs.readFileSync('supabase/migrations/' + exclusionFile, 'utf8'));
  await db.query("insert into hommio_dtc_collection_exclusion(customer_id,shop_domain,collection_id) values (826,'qa.myshopify.com',$1)",[fresh.id]);
  assert.deepEqual((await picker(826)).collections,[]);
  assert.equal((await picker(826)).selectedId,null);
  assert.deepEqual((await read())[0].products,[]);
  await assert.rejects(choose(fresh.id,usable.revision), { code:'23514' });
  assert.deepEqual(await value('select hommio_for_you_selectable_collections(824,$1,$2) value',[
    'other.myshopify.com',JSON.stringify([{...fresh,productIds:pids(1)}]),
  ]),[{id:fresh.id,title:fresh.title}]);

  await db.exec("update hommio_product set status='archived' where customer_id=826 and external_id in ('gid://shopify/Product/1','gid://shopify/Product/2')");
  assert.deepEqual((await picker(826)).collections,[]);
  assert.deepEqual((await read())[0].products,[]);


});
