const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { PGlite } = require('@electric-sql/pglite');

test('first coupon thresholds use the existing atomic transaction', async () => {
  const db = new PGlite();
  const a = '00000000-0000-0000-0000-000000000001';
  const b = '00000000-0000-0000-0000-000000000002';
  const c = '00000000-0000-0000-0000-000000000003';
  try {
    await db.exec(`
      create role anon; create role authenticated; create role service_role;
      create table customer(id bigint primary key);
      insert into customer values(1),(2);
      create table fc_coupon_campaign(campaign_id uuid primary key);
      create table hommio_integration(customer_id bigint, provider text, status text);
      create function hommio_toki_program(bigint,text) returns boolean language sql as 'select false';
    `);
    for (const name of ['20261201200000_hommio_coupon.sql','20261203025951_hommio_point_thresholds.sql','20261208101500_hommio_first_point_threshold.sql']) {
      await db.exec(readFileSync(resolve(__dirname,'../../supabase/migrations',name),'utf8'));
    }
    await db.exec(`
      insert into hommio_coupon(id,customer_id,channel,source,external_id,title,enabled)
      values ('${a}',1,'dtc','shopify','one','First',false),
             ('${b}',1,'dtc','shopify','two','Second',false),
             ('${c}',2,'dtc','shopify','three','Other',true);
    `);
    const save = changes => db.query('select hommio_publish_point_thresholds(1,$1::jsonb)',[JSON.stringify(changes)]);
    await assert.rejects(() => save([{id:a,expected:null,points:80},{id:c,expected:null,points:50}]));
    assert.deepEqual((await db.query('select points from hommio_coupon_unlock')).rows,[]);
    assert.deepEqual((await db.query('select enabled from hommio_coupon where customer_id=1 order by id')).rows,[{enabled:false},{enabled:false}]);
    await save([{id:a,expected:null,points:80},{id:b,expected:null,points:0}]);
    assert.deepEqual((await db.query('select enabled from hommio_coupon where customer_id=1 order by id')).rows,[{enabled:true},{enabled:true}]);
    await save([{id:a,expected:null,points:80}]);
    await assert.rejects(() => save([{id:a,expected:null,points:60}]));
    await save([{id:a,expected:80,points:120}]);
    await db.query('update hommio_coupon set enabled=false where id=$1',[b]);
    await assert.rejects(() => save([{id:b,expected:null,points:0}]));
    assert.deepEqual((await db.query('select enabled from hommio_coupon where id=$1',[b])).rows,[{enabled:false}]);
    await save([{id:a,expected:120,points:0}]);
    assert.deepEqual((await db.query('select points from hommio_coupon_unlock where coupon_id=$1',[a])).rows,[{points:0}]);
    assert.deepEqual((await db.query('select enabled from hommio_coupon where id=$1',[a])).rows,[{enabled:true}]);
    await db.exec("insert into hommio_integration values (1,'toki','ready')");
    await assert.rejects(() => save([{id:a,expected:0,points:130}]));
    assert.deepEqual((await db.query('select points from hommio_coupon_unlock order by coupon_id')).rows,[{points:0},{points:0}]);
  } finally { await db.close(); }
});
