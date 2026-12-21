const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { PGlite } = require('@electric-sql/pglite');

const migration = name => readFileSync('supabase/migrations/' + name + '.sql', 'utf8');
const insert = (db, id, provider) => db.query(
  'insert into hommio_integration (customer_id, provider) values ($1, $2)', [id, provider]
);

test('a new integration table only accepts Toki credentials', async t => {
  const db = new PGlite();
  t.after(() => db.close());
  const sql = migration('20261130200000_hommio_order_box_card');
  await db.exec(sql.match(/create table if not exists public\.hommio_integration \([\s\S]*?\n\);/)[0]);
  await insert(db, 1, 'toki');
  const { rows } = await db.query("select pg_get_constraintdef(oid) as rule from pg_constraint where conname = 'hommio_integration_provider_check'");
  assert.deepEqual(rows[0].rule.match(/'[^']*'/g), ["'toki'"]);
});

test('upgrading twice preserves old records and restricts new credentials', async t => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`create table hommio_integration (
    customer_id bigint not null, provider text not null,
    constraint hommio_integration_provider_check check (provider in ('toki', 'legacy'))
  )`);
  await insert(db, 1, 'legacy');
  await insert(db, 1, 'toki');
  const upgrade = migration('20261221151000_hommio_toki_provider_only');
  await db.exec(upgrade);
  await db.exec(upgrade);
  await assert.rejects(insert(db, 2, 'legacy'), { code: '23514' });
  await insert(db, 2, 'toki');
  const { rows } = await db.query('select provider from hommio_integration order by provider');
  assert.deepEqual(rows.map(row => row.provider), ['legacy', 'toki', 'toki']);
});
