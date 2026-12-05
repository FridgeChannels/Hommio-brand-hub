const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { test } = require('node:test');
const { PGlite } = require('@electric-sql/pglite');

const tables = [
  'customer', 'order', 'order_item', 'hommio_order_channel',
  'hommio_box', 'hommio_card', 'hommio_list_item', 'hommio_coupon',
];

test('only the service role can read or change private DTC business tables', async () => {
  const db = new PGlite();
  try {
    await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;`);
    for (const table of tables) {
      await db.exec(`
        create table public."${table}" (id bigint primary key, marker text not null);
        insert into public."${table}" values (1, 'synthetic workspace row');
        grant all on public."${table}" to public, anon, authenticated, service_role;
      `);
    }

    await db.exec(readFileSync(join(__dirname, '../../supabase/migrations/20261205055400_hommio_private_dtc_business_tables.sql'), 'utf8'));
    const { rows: security } = await db.query(`
      select relname from pg_class where relnamespace = 'public'::regnamespace
        and relrowsecurity and relname = any($1::text[]) order by relname
    `, [tables]);
    assert.deepEqual(security.map(row => row.relname), [...tables].sort());

    for (const role of ['anon', 'authenticated']) {
      await db.exec(`set role ${role}`);
      for (const table of tables) {
        await assert.rejects(db.query(`select marker from public."${table}"`), { code: '42501' });
        await assert.rejects(db.query(`update public."${table}" set marker = 'changed'`), { code: '42501' });
      }
      await db.exec('reset role');
    }

    await db.exec('set role service_role');
    for (const table of tables) {
      const { rows } = await db.query(`update public."${table}" set marker = 'verified' returning marker`);
      assert.deepEqual(rows, [{ marker: 'verified' }]);
    }
  } finally {
    await db.close();
  }
});
