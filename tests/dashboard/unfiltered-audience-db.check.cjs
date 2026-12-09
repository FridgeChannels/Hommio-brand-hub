const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { PGlite } = require('@electric-sql/pglite');

test('counts 3,000 registered cards without loading facts for unfiltered audiences', async () => {
  const db = new PGlite();
  try {
    const base = readFileSync('supabase/migrations/20261204103352_hommio_audience_batch_scope.sql', 'utf8');
    const audience = readFileSync('supabase/migrations/20261204063654_hommio_sn_audience.sql', 'utf8');
    const fn = (sql, name) => sql.match(new RegExp('create (?:or replace )?function public\\.' + name + '\\([\\s\\S]*?\\$\\$;'))[0];
    await db.exec(`
      create table hommio_sn_registered(customer_id bigint, channel text, box_id uuid, sn text);
      create sequence audience_fact_reads;
      create function public.hommio_sn_facts(bigint,text,text) returns jsonb language plpgsql as $$
      begin
        perform nextval('public.audience_fact_reads');
        return jsonb_build_object('household_size',jsonb_build_array(case when $3='CARD3000' then '2' else '1' end));
      end $$;
      insert into hommio_sn_registered
        select 826,'dtc',('00000000-0000-4000-8000-00000000000'||((i-1)/1000+1))::uuid,'CARD'||i
        from generate_series(1,3000) i;
      insert into hommio_sn_registered values (826,'amazon',null,'AMAZON'),(251,'dtc',null,'OTHER');
    `);
    await db.exec(fn(audience, 'hommio_sn_matches') + fn(base, 'hommio_sn_group_match')
      + fn(base, 'hommio_sn_count_groups').replace('hommio_sn_count_groups', 'hommio_count_household_groups'));
    await db.exec(readFileSync('supabase/migrations/20261209025005_hommio_unfiltered_audience_count.sql', 'utf8'));
    const all = { id: 'all', type: 'custom', cardScope: 'all', batchIds: [], filters: [], exclusions: [] };
    const batch = { ...all, id: 'batch', cardScope: 'batches', batchIds: ['00000000-0000-4000-8000-000000000003'] };
    const report = async (...groups) => (await db.query(
      "select hommio_count_household_groups(826,'dtc',$1) as result", [JSON.stringify(groups)],
    )).rows[0].result;

    const unfiltered = await report(all, batch);
    assert.equal(unfiltered.eligible, 3000);
    assert.equal(unfiltered.unique, 3000);
    assert.equal(unfiltered.overlapping, 1000);
    assert.deepEqual(unfiltered.groups.map(group => group.final), [3000, 1000]);
    assert.equal((await db.query('select is_called from audience_fact_reads')).rows[0].is_called, false);

    const filter = [{ filter: 'household_size', operator: 'is', values: ['2'] }];
    const filtered = await report({ ...all, filters: [filter] }, { ...batch, exclusions: [filter] });
    assert.deepEqual(filtered.groups.map(group => group.final), [1, 999]);
    assert.equal(filtered.unique, 1000);
    assert.equal(filtered.overlapping, 0);
  } finally {
    await db.close();
  }
});
