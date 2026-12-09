-- Apply the business timezone to current routine definitions. Preserve absolute
-- timestamps, persisted date-only keys, routine signatures, grants and policies.
do $migration$
declare
  routine record;
  definition text;
  eastern text := quote_literal('America/New_York');
  next_day text := '(((day_start at time zone ''America/New_York'') + interval ''1 day'') at time zone ''America/New_York'')';
begin
  for routine in
    select p.oid, p.proname
    from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid = p.pronamespace
    where (n.nspname = 'public' and p.proname in (
      'hommio_audience_profiles', 'hommio_bulk_audience_cards', 'hommio_sn_facts',
      'hommio_monthly_open_unit', 'hommio_monthly_open_progress', 'hommio_card_earn_actions', 'hommio_record_tap_earning_events',
      'hommio_settle_activity_points', 'hommio_settle_purchase_points', 'hommio_settle_shopping_points',
      'hommio_toki_card_action', 'hommio_toki_reserve', 'hommio_claim_shopify_catalog_sync',
      'hommio_apply_shopify_catalog_rows', 'hommio_worker_daily_community_settings',
      'hommio_worker_begin_daily_community', 'hommio_save_next_community_discovery'
    )) or (n.nspname = 'hommio_discovery_worker_private' and p.proname = 'hommio_worker_begin_daily_community')
  loop
    definition := pg_catalog.pg_get_functiondef(routine.oid);
    definition := replace(replace(definition, quote_literal('UTC'), eastern), quote_literal('Asia/Shanghai'), eastern);
    if routine.proname in ('hommio_card_earn_actions', 'hommio_settle_activity_points', 'hommio_settle_shopping_points') then
      definition := regexp_replace(definition, 'day_start\s*\+\s*interval\s+''24 hours''', next_day, 'g');
    end if;
    if routine.proname = 'hommio_monthly_open_unit' then
      definition := replace(definition, '''2027-01-01T00:00:00Z''::timestamptz',
        '(''2027-01-01 00:00:00''::timestamp at time zone ''America/New_York'')');
    end if;
    if definition <> pg_catalog.pg_get_functiondef(routine.oid) then
      execute definition;
    end if;
  end loop;
end;
$migration$;

update public.hommio_sn_dimension
set source = 'Observed card-open periods over 30 days, in Eastern Time. Includes direct page opens.'
where key = 'active_time';
