-- Legacy predicates reproduced for diagnostic counts only, no business IDs in output.
with evt as (
 select e.*,exists(select from public.hommio_sn_registered r where (r.customer_id,r.channel,r.sn)=(e.customer_id,e.channel,e.sn)
 and e.occurred_at between r.created_at and statement_timestamp()) as registered,
 (coalesce(e.properties->>'sample','false')='false' and coalesce(e.properties->>'demo','false')='false'
  and coalesce(e.properties->>'environment','production')='production') as legacy_filter
 from public.hommio_event e where e.name='open_card'
), measured as (
 select count(*) as raw_open_events,count(*) filter(where registered and legacy_filter and occurred_at>=statement_timestamp()-interval '30 days') as legacy_eligible,
 count(*) filter(where registered and legacy_filter and occurred_at>=statement_timestamp()-interval '30 days' and not (properties ? 'environment')) as no_environment,
 count(*) filter(where not registered) as outside_current_registration,
 count(*) filter(where customer_id=9017 and registered and legacy_filter and occurred_at>=statement_timestamp()-interval '30 days') as local_demo_brand_eligible
 from evt
)
select jsonb_pretty(to_jsonb(measured)||jsonb_build_object('at',statement_timestamp(),'source','isolated local')) from measured;
