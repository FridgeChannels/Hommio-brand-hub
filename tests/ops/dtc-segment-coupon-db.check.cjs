const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { test } = require('node:test');
const { PGlite } = require('@electric-sql/pglite');

test('DTC coupon range fallback respects active segment bindings', async () => {
  const db = new PGlite();
  const migration = resolve(__dirname, '../../supabase/migrations/20261205140514_hommio_dtc_segment_coupon_eligibility.sql');
  const list = async magnet => {
    const { rows } = await db.query('select public.fc_list_available_coupon_campaigns($1) as result', [magnet]);
    return rows[0].result.campaigns.map(campaign => campaign.key).sort();
  };
  try {
    await db.exec(`
      create table public.magnet(id bigint, customer_id bigint, sn text);
      create table public.fc_user_identity(fc_user_id text, customer_id bigint, magnet_id bigint, updated_at timestamptz);
      create table public.hommio_card(sn text, customer_id bigint, channel text);
      create table public.klaviyo_profile_segment(fc_user_id text, customer_id bigint, segment_id text);
      create table public.klaviyo_segment(customer_id bigint, segment_id text, name text);
      create table public.fc_segment_coupon_config(customer_id bigint, segment_id text, discount_type text,
        min_discount_ratio numeric, max_discount_ratio numeric, priority int, is_active boolean, is_default boolean);
      create table public.fc_coupon_campaign(campaign_id uuid primary key, customer_id bigint, campaign_key text,
        value numeric, discount_type text, status text, starts_at timestamptz, ends_at timestamptz);
      create table public.fc_coupon_campaign_segments(customer_id bigint, campaign_id uuid,
        klaviyo_segment_id text, klaviyo_segment_name text, priority int, status text);
      create function public.hommio_card_context(text) returns table(customer_id bigint,channel text)
        language sql stable as $$ select c.customer_id,c.channel from public.hommio_card c where c.sn=$1 $$;
      create function public.fc_user_coupon_segment_ids(bigint,text) returns table(segment_id text)
        language sql stable as $$ select s.segment_id from public.klaviyo_profile_segment s
          where s.customer_id=$1 and s.fc_user_id=$2 $$;
      create function public.fc_customer_uses_presence_segment_mode(bigint) returns boolean
        language sql stable as $$ select false $$;
      create function public.fc_campaign_is_allocatable(bigint,uuid,bigint) returns boolean
        language sql stable as $$ select true $$;
      create function public.fc_list_unavailable_segment_campaigns(bigint,text,bigint) returns jsonb
        language sql stable as $$ select '[]'::jsonb $$;
      create function public.fc_build_available_campaign_json(public.fc_coupon_campaign,jsonb) returns jsonb
        language sql stable as $$ select jsonb_build_object('key', $1.campaign_key) $$;

      insert into public.magnet values (1,7,'VIP-CARD'),(2,7,'OTHER-CARD'),(3,7,'GUEST-CARD'),(4,7,'LEGACY-CARD');
      insert into public.hommio_card values ('VIP-CARD',7,'dtc'),('OTHER-CARD',7,'dtc'),('GUEST-CARD',7,'dtc');
      insert into public.fc_user_identity values ('vip',7,1,now()),('other',7,2,now()),('legacy',7,4,now());
      insert into public.klaviyo_profile_segment values ('vip',7,'VIP'),('other',7,'OTHER'),('legacy',7,'OTHER');
      insert into public.fc_segment_coupon_config values
        (7,'OTHER','percentage',0,0.3,1,true,false),(7,'DEFAULT','percentage',0,0.3,0,true,true);
      insert into public.fc_coupon_campaign values
        ('00000000-0000-4000-8000-000000000001',7,'restricted',15,'percentage','active',null,null),
        ('00000000-0000-4000-8000-000000000002',7,'generic',10,'percentage','active',null,null),
        ('00000000-0000-4000-8000-000000000003',7,'explicit-default',5,'percentage','draft',null,null);
      insert into public.fc_coupon_campaign_segments values
        (7,'00000000-0000-4000-8000-000000000001','VIP','VIP',1,'active'),
        (7,'00000000-0000-4000-8000-000000000002','VIP','VIP',0,'inactive');
    `);
    await db.exec(readFileSync(migration, 'utf8'));
    assert.deepEqual(await list(1), ['restricted']);
    assert.deepEqual(await list(2), ['generic']);
    assert.deepEqual(await list(3), ['generic']);
    assert.deepEqual(await list(4), ['generic', 'restricted']);

    await db.exec(`
      update public.fc_coupon_campaign set status='active' where campaign_key='explicit-default';
      insert into public.fc_coupon_campaign_segments values
        (7,'00000000-0000-4000-8000-000000000003','DEFAULT','Default',1,'active');
    `);
    assert.deepEqual(await list(3), ['explicit-default']);
  } finally {
    await db.close();
  }
});
