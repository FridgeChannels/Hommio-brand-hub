begin read only;
with cards as (
 select distinct r.customer_id,r.channel,r.scope_id,r.sn from hi.route r join hi.scope s using(customer_id,channel,scope_id)
 where s.customer_id=9017 and s.channel='dtc' and s.store_ref='hommio-p0a-demo.myshopify.com'
 and s.state='active' and r.slot='recipe.read' and r.starts_at<=statement_timestamp() and (r.ends_at is null or r.ends_at>statement_timestamp())
), inspected as (
 select c.*,public.hommio_demo_recipe_report(customer_id,channel,sn) report from cards c
)
select jsonb_pretty(jsonb_build_object('asOf',statement_timestamp(),'recipe','90170000-0000-4000-8000-000000000021',
 'routedCards',count(*),'observedStarts',count(*) filter(where exists(select from jsonb_array_elements(report->'recipes') x where x->>'recipeId'='90170000-0000-4000-8000-000000000021' and (x->>'starts')::bigint>0)),
 'observedFiveSeconds',count(*) filter(where exists(select from jsonb_array_elements(report->'recipes') x where x->>'recipeId'='90170000-0000-4000-8000-000000000021' and (x->>'qualified')::bigint>0)),
 'unknownCoverage',count(*) filter(where report->>'coverage' is distinct from 'observed'))) from inspected;
rollback;
