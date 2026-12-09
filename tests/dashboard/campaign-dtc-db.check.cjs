const assert = require('node:assert/strict');
const { readFileSync, readdirSync } = require('node:fs');
const { resolve } = require('node:path');
const { test } = require('node:test');
const { PGlite } = require('@electric-sql/pglite');

const migration = readFileSync(resolve(__dirname, '../../supabase/migrations/20261202211000_hommio_campaign_delivery.sql'), 'utf8');
const functionStart = migration.indexOf('create or replace function public.hommio_save_campaign(');
const functionEnd = migration.indexOf('create table public.hommio_campaign_survey_completion');
assert.ok(functionStart >= 0 && functionEnd > functionStart, 'Campaign persistence SQL must exist in the migration.');

test('Banner audience names stay unique across saved configurations in one brand and channel', async () => {
  const db = new PGlite();
  try {
    await db.exec(`create table public.hommio_campaign(id uuid primary key default gen_random_uuid(),
      customer_id bigint, channel text, draft_payload jsonb, sn_groups jsonb, audience_groups jsonb);`);
    const groups = (...names) => names.map((name,index)=>({id:`rule-${index}`,name}));
    const draft = (...names) => ({audienceGroups:groups(...names)});
    const insert = async (brand,channel,names) => (await db.query(
      'insert into public.hommio_campaign(customer_id,channel,draft_payload) values ($1,$2,$3) returning id',
      [brand,channel,draft(...names)])).rows[0].id;
    const first = await insert(824,'dtc',['Early Access']);
    const historical = await insert(824,'dtc',['Early Access']);
    const directory = resolve(__dirname,'../../supabase/migrations');
    const files = readdirSync(directory).filter(name=>name.endsWith('_hommio_banner_audience_names.sql'));
    for (const file of files) await db.exec(readFileSync(resolve(directory,file),'utf8'));
    const collision = {code:'23505',constraint:'hommio_banner_audience_name_unique'};
    await assert.rejects(insert(824,'dtc',['\tEARLY ACCESS  ']),collision);
    await assert.rejects(insert(824,'dtc',['VIP','vip']),collision);
    assert.ok(await insert(824,'amazon',['Early Access']));
    assert.ok(await insert(825,'dtc',['Early Access']));
    await db.query('update public.hommio_campaign set draft_payload=$2 where id=$1',[historical,draft('Another group')]);
    await db.query('update public.hommio_campaign set draft_payload=$2 where id=$1',[first,draft('Early Access')]);
    await assert.rejects(db.query('update public.hommio_campaign set sn_groups=$2 where id=$1',[first,groups('Another group')]),collision);
    await db.query('update public.hommio_campaign set sn_groups=$2,draft_payload=null where id=$1',[first,groups('Early Access')]);
    await assert.rejects(insert(824,'dtc',['early access']),collision);
    await assert.rejects(db.query('update public.hommio_campaign set audience_groups=$2 where id=$1',[historical,groups('Early Access')]),collision);
  } finally {
    await db.close();
  }
});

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
