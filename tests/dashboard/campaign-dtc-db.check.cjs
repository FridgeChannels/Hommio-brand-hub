const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { test } = require('node:test');
const { PGlite } = require('@electric-sql/pglite');

const migration = readFileSync(resolve(__dirname, '../../supabase/migrations/20261202211000_hommio_campaign_delivery.sql'), 'utf8');
const functionStart = migration.indexOf('create or replace function public.hommio_save_campaign(');
const functionEnd = migration.indexOf('create table public.hommio_campaign_survey_completion');
assert.ok(functionStart >= 0 && functionEnd > functionStart, 'Campaign persistence SQL must exist in the migration.');

test('DTC Campaign drafts preserve published Banner content until the same brand publishes again', async () => {
  const db = new PGlite();
  const audience = [{ kind: 'dimension', dimensionKey: 'city', value: 'Austin' }];
  const liveBanner = { title: 'Published DTC Banner', ctaLabel: 'Shop now', imageUrl: 'https://example.test/first.webp', background: '#246e82' };
  const revisedBanner = { title: 'Updated DTC Banner', ctaLabel: 'See the range', imageUrl: 'https://example.test/next.webp', background: '#b43944' };
  const save = async ({ brand = 7, id = null, name, banner, draft = null }) => {
    const { rows } = await db.query(`select public.hommio_save_campaign(
      $1, $2, 'dtc', $3, '2026-12-01T00:00:00Z', '2026-12-31T00:00:00Z', 3, $4::jsonb, $5::jsonb, $6::jsonb
    ) as id`, [brand, id, name, JSON.stringify(audience), JSON.stringify([{ block_type: 'hero', payload: banner }]), draft && JSON.stringify(draft)]);
    return rows[0].id;
  };
  const read = async id => {
    const { rows } = await db.query(`
      select c.name, c.status, c.draft_payload,
        (select jsonb_agg(b.payload order by b.sort) from public.hommio_content_block b
          where b.customer_id = c.customer_id and b.owner_id = c.id and b.owner_type = 'campaign') as banners,
        (select jsonb_agg(r.value) from public.hommio_audience_rule r
          where r.customer_id = c.customer_id and r.owner_id = c.id and r.owner_type = 'campaign') as cities
      from public.hommio_campaign c where c.id = $1 and c.customer_id = 7 and c.channel = 'dtc'`, [id]);
    return rows[0];
  };

  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create role service_role;
      create table public.hommio_campaign (
        id uuid primary key default gen_random_uuid(), customer_id bigint, channel text, name text,
        starts_at timestamptz, ends_at timestamptz, priority integer, status text, draft_payload jsonb
      );
      create table public.hommio_audience_rule (
        customer_id bigint, owner_type text, owner_id uuid, kind text, box_id uuid,
        dimension_key text, operator text, value text
      );
      create table public.hommio_content_block (
        customer_id bigint, owner_type text, owner_id uuid, block_type text, payload jsonb, sort integer
      );`);
    await db.exec(migration.slice(functionStart, functionEnd));

    const draft = { name: 'Initial DTC Campaign', banner: liveBanner };
    const id = await save({ name: draft.name, banner: liveBanner, draft });
    assert.deepEqual(await read(id), { name: draft.name, status: 'draft', draft_payload: draft, banners: null, cities: null });

    await save({ id, name: 'Live DTC Campaign', banner: liveBanner });
    const published = { name: 'Live DTC Campaign', status: 'published', draft_payload: null, banners: [liveBanner], cities: ['Austin'] };
    assert.deepEqual(await read(id), published);

    const revision = { name: 'Revised DTC Campaign', banner: revisedBanner };
    await save({ id, name: revision.name, banner: revisedBanner, draft: revision });
    assert.deepEqual(await read(id), { ...published, draft_payload: revision });

    await assert.rejects(save({ brand: 8, id, name: 'Another brand', banner: revisedBanner }), /Campaign is not on this channel/);
    assert.deepEqual(await read(id), { ...published, draft_payload: revision });

    await save({ id, name: revision.name, banner: revisedBanner });
    assert.deepEqual(await read(id), { ...published, name: revision.name, banners: [revisedBanner] });
  } finally {
    await db.close();
  }
});
