begin read only;
with actions as (
 select e.id,e.name,e.properties,e.occurred_at,r.id as receipt_id,r.primary_subject,
 array_agg(u.purpose order by u.purpose) as purposes
 from public.hommio_event e join hi.receipt r on (r.customer_id,r.channel,r.origin_action_ref,r.source_kind,r.source_key)=(e.customer_id,e.channel,e.id::text,e.name,e.properties->>'view_id')
 join hi.receipt_use u on (u.customer_id,u.channel,u.scope_id,u.receipt_id)=(r.customer_id,r.channel,r.scope_id,r.id)
 where (e.customer_id,e.channel,e.sn)=(9017,'dtc','DEMO-P0A-RECIPE') and e.name in ('recipe_read_started','recipe_read_5s')
 group by e.id,r.customer_id,r.channel,r.scope_id,r.id
)
select jsonb_pretty(jsonb_build_object('at',statement_timestamp(),'events',(select jsonb_agg(to_jsonb(a) order by occurred_at) from actions a),
 'cardReport',public.hommio_demo_recipe_report(9017,'dtc','DEMO-P0A-RECIPE'),
 'rewardEvents',(select count(*) from public.hommio_event where customer_id=9017 and sn='DEMO-P0A-RECIPE' and name='complete_recipe'),
 'recipeRewardPoints',(select coalesce(sum(points),0) from public.hommio_point_ledger where customer_id=9017 and sn='DEMO-P0A-RECIPE' and action_key='complete_recipe')));
rollback;
