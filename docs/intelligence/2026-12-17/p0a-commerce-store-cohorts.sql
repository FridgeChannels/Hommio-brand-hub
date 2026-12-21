-- Evidence coverage from the explicitly routed QA window. One row means a card with observed behavior.
-- This read does not publish marketing membership or interpret an unobserved card as a non-member.
with routed as (
 select r.customer_id,r.channel,r.sn,r.scope_id,r.id,r.starts_at,r.ends_at from hi.route r
 where r.customer_id=9017 and r.channel='dtc' and r.sn='DEMO-P0A-QA' and r.slot='commerce.catalog'
), actions as (
 select e.id,e.sn,e.name,e.occurred_at,e.properties p from public.hommio_event e join routed r
   on (r.customer_id,r.channel,r.sn)=(e.customer_id,e.channel,e.sn)
   and r.scope_id::text=e.properties->'store'->>'store_scope_id' and r.id::text=e.properties->'store'->>'route_id'
 where e.occurred_at>=greatest(r.starts_at,now()-interval '30 days') and (r.ends_at is null or e.occurred_at<r.ends_at)
 and e.properties->>'product_id'='90170000-0000-4000-8000-000000000001'
), pairs as (
 select distinct c.sn,c.p->>'placement' as place from actions c join actions i on i.sn=c.sn and i.name='product_impression'
 and (i.p->>'view_id',i.p->>'placement',i.p->>'content_version')=(c.p->>'view_id',c.p->>'placement',c.p->>'content_version')
 and i.occurred_at<=c.occurred_at where c.name='recommendation_click'
), carts as (
 select distinct on(sn,p->>'cart_id',p->>'variant_id') sn,name from actions where name in('cart_add','cart_remove','cart_quantity_change')
 order by sn,p->>'cart_id',p->>'variant_id',(p->>'sequence')::bigint desc,occurred_at desc,id desc
)
select jsonb_build_object('card',(select min(sn) from actions),'grain','card','product','Vanilla Oat Bites',
 'placements_with_exposure_then_click',(select jsonb_agg(place order by place) from pairs),
 'cards_with_add',(select count(distinct sn) from actions where name='cart_add'),
 'cart_variant_lines_with_last_observed_removal',(select count(*) from carts where name='cart_remove'));
