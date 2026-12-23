-- DTC recipe counts are independent of wallet membership and other Intelligence enrollment.
alter table public.hommio_brand_setting add column dtc_recipe_tracking boolean not null default true;

create table public.hommio_recipe_view (
  customer_id bigint not null,
  sn text not null,
  view_id uuid not null,
  recipe_id uuid not null references public.hommio_recipe(id) on delete cascade,
  opened_at timestamptz not null default statement_timestamp(),
  qualified_at timestamptz,
  primary key (customer_id,view_id),
  foreign key (customer_id,sn) references public.hommio_card(customer_id,sn) on delete cascade,
  check (qualified_at >= opened_at + interval '5 seconds')
);
create index hommio_recipe_view_period on public.hommio_recipe_view(customer_id,opened_at);
alter table public.hommio_recipe_view enable row level security;
revoke all on public.hommio_recipe_view from public,anon,authenticated,service_role;

create function hi.recipe_managed_store(k bigint) returns boolean
language sql stable set search_path='' as $$
  select exists(select from hi.control where customer_id=k and channel='dtc'
    and placement='registered_card' and feature='p0a' and effective_at<=statement_timestamp())
$$;

create function public.hommio_dtc_recipe_observe(p_sn text,p_recipe uuid,p_view uuid,p_start uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  k bigint;
  prior hi.p0a_readable_action;
  event_id uuid;
  event_name text;
  props jsonb;
  at_time timestamptz := statement_timestamp();
begin
  if p_view is null or (p_start is not null and p_start<>p_view) then return '{}'; end if;
  begin
    select cc.customer_id into strict k
    from public.hommio_card_context(p_sn) cc
    join public.hommio_card c on c.customer_id=cc.customer_id and c.sn=p_sn
    join public.hommio_recipe_channel rc on rc.customer_id=cc.customer_id
      and rc.channel='dtc' and rc.recipe_id=p_recipe and rc.enabled
    join public.hommio_recipe r on r.id=rc.recipe_id and
      ((r.owner='brand' and r.customer_id=cc.customer_id) or (r.owner='hommio' and r.customer_id is null))
    left join public.hommio_brand_setting b on b.customer_id=cc.customer_id
    where cc.channel='dtc' and c.preview_channel is null and lower(p_sn) not like 'sample-%'
      and coalesce(b.dtc_recipe_tracking,true);
  exception when no_data_found or too_many_rows then return '{}';
  end;

  -- A previously managed store or card must keep its current source-permission decision.
  if hi.recipe_managed_store(k)
    or exists(select from hi.subject s where (s.customer_id,s.channel,s.kind,s.sn)=(k,'dtc','card',p_sn))
    or exists(select from hi.route rt where (rt.customer_id,rt.channel,rt.slot,rt.sn)=(k,'dtc','p0a.collect',p_sn)) then
    perform pg_advisory_xact_lock(hashtextextended(p_view::text,k));
    select a.* into prior from hi.p0a_readable_action a
      join hi.subject s on s.customer_id=a.customer_id and s.id=a.primary_subject and s.sn=p_sn
      where a.customer_id=k and a.channel='dtc' and a.environment='live' and a.action_id=p_view
        and a.event_name='recipe_read_start' and a.properties->>'ref'=p_recipe::text;
    props:=jsonb_build_object('surface','recipe','visit',p_view,'ref',p_recipe);
    if p_start is null then
      if prior.action_id is not null then return jsonb_build_object('eventId',p_view); end if;
      event_name:='recipe_read_start';
      event_id:=p_view;
    else
      if prior.action_id is null or at_time<prior.occurred_at+interval '5 seconds' then return '{}'; end if;
      if exists(select from hi.p0a_readable_action a where a.customer_id=k and a.environment='live'
        and a.primary_subject=prior.primary_subject and a.event_name='recipe_read_qualified'
        and a.properties->>'turn'=p_view::text) then return '{}'; end if;
      event_name:='recipe_read_qualified';
      event_id:=gen_random_uuid();
      props:=props||jsonb_build_object('turn',p_view);
    end if;
    if public.hommio_p0a_observe(k,p_sn,prior.scope_id,'live',event_id,event_name,at_time,props)->>'eventId'=event_id::text then
      return jsonb_build_object('eventId',event_id);
    end if;
    return '{}';
  end if;

  if p_start is null then
    insert into public.hommio_recipe_view(customer_id,sn,view_id,recipe_id)
      values(k,p_sn,p_view,p_recipe) on conflict(customer_id,view_id) do nothing;
    if exists(select from public.hommio_recipe_view where customer_id=k and sn=p_sn and view_id=p_view and recipe_id=p_recipe)
      then return jsonb_build_object('eventId',p_view); end if;
  else
    update public.hommio_recipe_view set qualified_at=at_time
      where customer_id=k and sn=p_sn and view_id=p_view and recipe_id=p_recipe
        and qualified_at is null and opened_at+interval '5 seconds'<=at_time;
  end if;
  return '{}';
end $$;
revoke all on function hi.recipe_managed_store(bigint),public.hommio_dtc_recipe_observe(text,uuid,uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.hommio_dtc_recipe_observe(text,uuid,uuid,uuid) to service_role;

create or replace function public.hommio_recipe_engagement(p_customer bigint,p_from timestamptz,p_to timestamptz)
returns jsonb language sql stable security definer set search_path='' as $$
with program as (
 select coalesce(public.hommio_toki_program(p_customer,'dtc'),false) as toki,
 coalesce((select b.dtc_recipe_tracking from public.hommio_brand_setting b where b.customer_id=p_customer),true)
 and (not hi.recipe_managed_store(p_customer) or exists(select from hi.scope s where s.customer_id=p_customer and s.channel='dtc'
   and hi.p0a_store_on(p_customer,s.scope_id,'live'))) as tracking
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
), pilot_views as (
 select s.recipe,count(distinct s.action_id) as views,count(distinct s.action_id) filter(where f.action_id is not null) as reads
 from actions s left join actions f on f.event_name='recipe_read_qualified'
   and (f.scope_id,f.primary_subject,f.recipe,f.started)=(s.scope_id,s.primary_subject,s.recipe,s.action_id::text)
   and f.occurred_at>=s.occurred_at+interval '5 seconds'
 where s.event_name='recipe_read_start' group by s.recipe
), views as (
 select recipe,sum(views) as views,sum(reads) as reads from (
   select * from pilot_views
   union all
   select recipe_id::text,count(*),count(*) filter(where qualified_at<=p_to)
   from public.hommio_recipe_view where customer_id=p_customer and opened_at between p_from and p_to
   group by recipe_id
 ) combined group by recipe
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
 select lower(e.subject) as recipe,e.reward_amount as amount
 from public.hommio_toki_activity_event e join public.hommio_toki_activity_rule r on r.id=e.rule_id
 join public.hommio_integration i on i.customer_id=r.customer_id and i.provider='toki' and i.toki_shop_domain=r.shop_domain
 where r.customer_id=p_customer and r.rule_key='complete_recipe'
 and e.state='confirmed' and e.occurred_at between p_from and p_to
 union all
 select lower(e.properties->>'recipe_id'),(e.properties->>'points_awarded')::numeric
 from public.hommio_event e where e.customer_id=p_customer and e.channel='dtc'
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
