-- Aggregate only. The existing observation view enforces current authorization,
-- expiration and tombstones. Card and member identifiers never leave the RPC.
create function public.hommio_recipe_engagement(p_customer bigint,p_from timestamptz,p_to timestamptz)
returns jsonb language sql stable security definer set search_path='' as $$
with program as (
 select coalesce(public.hommio_toki_program(p_customer,'dtc'),false) as toki,
 exists(select from hi.scope s where s.customer_id=p_customer and s.channel='dtc'
   and hi.p0a_store_on(p_customer,s.scope_id,'live')) as tracking
), catalog as (
 select r.id::text as recipe,r.title,c.enabled from public.hommio_recipe_channel c
 join public.hommio_recipe r on r.id=c.recipe_id
 where c.customer_id=p_customer and c.channel='dtc'
 and ((r.customer_id=p_customer and r.owner='brand') or (r.customer_id is null and r.owner='hommio'))
), actions as materialized (
 select a.action_id,a.primary_subject,a.scope_id,a.event_name,a.properties->>'ref' as recipe,
   a.properties->>'turn' as started,a.occurred_at
 from hi.p0a_readable_action a
 where a.customer_id=p_customer and a.channel='dtc' and a.environment='live'
 and a.occurred_at between p_from and p_to and a.event_name in ('recipe_read_start','recipe_read_qualified')
), views as (
 select s.recipe,count(distinct s.action_id) as views,count(distinct s.action_id) filter(where f.action_id is not null) as reads
 from actions s left join actions f on f.event_name='recipe_read_qualified'
   and (f.scope_id,f.primary_subject,f.recipe,f.started)=(s.scope_id,s.primary_subject,s.recipe,s.action_id::text)
   and f.occurred_at>=s.occurred_at+interval '5 seconds'
 where s.event_name='recipe_read_start' group by s.recipe
), additions as (
 select ingredient->>'recipe' as recipe,count(distinct (o.sn,o.operation_id)) as adds
 from public.hommio_list_operation o
 cross join lateral jsonb_array_elements(o.request->'changes') item
 cross join lateral jsonb_array_elements(item->'kitchen'->'sources') ingredient
 where o.customer_id=p_customer and o.created_at between p_from and p_to and o.sn not like 'sample-%'
 and item->>'action'='add' and ingredient ? 'recipe'
 and exists(select 1 from public.hommio_card_context(o.sn) cc where cc.customer_id=p_customer and cc.channel='dtc')
 group by 1
), awards as (
 select e.subject as recipe,e.reward_amount as amount
 from public.hommio_toki_activity_event e join public.hommio_toki_activity_rule r on r.id=e.rule_id
 join public.hommio_integration i on i.customer_id=r.customer_id and i.provider='toki' and i.toki_shop_domain=r.shop_domain
 where (select toki from program) and r.customer_id=p_customer and r.rule_key='complete_recipe'
 and e.state='confirmed' and e.occurred_at between p_from and p_to
 union all
 select e.properties->>'recipe_id',(e.properties->>'points_awarded')::numeric
 from public.hommio_event e where not (select toki from program) and e.customer_id=p_customer and e.channel='dtc'
 and e.name='complete_recipe' and e.occurred_at between p_from and p_to
 and e.sn not like 'sample-%' and e.properties->>'sample' is distinct from 'true'
 and e.properties->>'points_awarded' ~ '^[1-9][0-9]*$'
), earned as (
 select recipe,count(*) as rewards,sum(amount) filter(where amount>=0) as points,
 count(*) filter(where amount is null or amount<0) as missing from awards group by recipe
)
select jsonb_build_object('toki',p.toki,'tracking',p.tracking,'rows',coalesce((
 select jsonb_agg(jsonb_build_object('title',c.title,'views',coalesce(v.views,0),'reads',coalesce(v.reads,0),
 'adds',coalesce(a.adds,0),'rewards',coalesce(e.rewards,0),'points',case when e.rewards is null then 0 else e.points end,
 'missing',coalesce(e.missing,0)) order by coalesce(v.views,0) desc,c.title,c.recipe)
 from catalog c left join views v using(recipe) left join additions a using(recipe) left join earned e using(recipe)
 where c.enabled or v.views>0 or a.adds>0 or e.rewards>0
),'[]'::jsonb)) from program p
$$;
revoke all on function public.hommio_recipe_engagement(bigint,timestamptz,timestamptz) from public,anon,authenticated;
grant execute on function public.hommio_recipe_engagement(bigint,timestamptz,timestamptz) to service_role;
notify pgrst,'reload schema';
