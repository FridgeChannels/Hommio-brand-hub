-- Monthly operational reads in this isolated brand, independent of both TypeScript readers.
with data as materialized (
 select id,sn,name,occurred_at,properties from public.hommio_event where customer_id=9017 and channel='dtc'
 and sn is not null and sn not like 'sample-%' and coalesce(properties->>'sample','false')<>'true'
 and coalesce(properties->>'demo','false')<>'true' and coalesce(properties->>'environment','live') in ('production','live')
 and occurred_at between (date_trunc('month',statement_timestamp() at time zone 'America/New_York') at time zone 'America/New_York') and statement_timestamp()
 and name in ('quikr_search','quikr_open')
), searches as (
 select * from data where name='quikr_search' and jsonb_typeof(properties->'result_ids')='array'
), opened as (
 select distinct s.id from searches s join data o on o.name='quikr_open' and o.sn=s.sn and o.occurred_at>=s.occurred_at
 and o.properties->>'search_id'=s.id::text and s.properties->'result_ids' ? (o.properties->>'candidate_id')
 and coalesce(o.properties->>'entry','search_result')='search_result'
), expanded as (
 select distinct o.id from searches s join data o on o.name='quikr_open' and o.sn=s.sn and o.occurred_at>=s.occurred_at
 and o.properties->>'parent_search_id'=s.id::text and s.properties->'result_ids' ? 'shortcut:products'
 and o.properties->>'entry'='expanded_catalog' and o.properties->>'search_id' is null
)
select jsonb_pretty(jsonb_build_object('tenant',9017,'source','isolated DTC operational events','at',statement_timestamp(),'denominator',(select count(*) from searches),
 'numerator',(select count(*) from opened),'directShortcutOpens',(select count(*) from data where name='quikr_open' and properties->>'entry'='shortcut'),
 'expandedOpensWithVerifiedParent',(select count(*) from expanded),'olderUnclassifiedOpens',(select count(*) from data where name='quikr_open' and properties->>'entry' is null and properties->>'search_id' is null)));
