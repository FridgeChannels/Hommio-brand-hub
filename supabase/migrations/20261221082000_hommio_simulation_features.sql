-- H06b. Published configuration is shared. Identities, accruals and claims stay in sim_access.
create table sim_access.login_attempt(
 state_hash text primary key, browser_hash text not null, verifier text not null,
 visit_id uuid not null references sim_access.visit on delete cascade,
 shop_domain text not null, expires_at timestamptz not null
);
create table sim_access.login(
 token_hash text primary key, customer_id bigint not null, sn text not null, device_id text not null,
 generation uuid not null, shop_domain text not null, shopify_customer_id text not null, expires_at timestamptz not null,
 unique(customer_id,sn,device_id,generation)
);
create table sim_access.reward(
 customer_id bigint not null, sn text not null, action_key text not null, event_id uuid not null,
 subject text not null, earned_at timestamptz not null, points integer not null check(points>0),
 primary key(customer_id,sn,action_key,event_id)
);
create index sim_reward_period on sim_access.reward(customer_id,sn,action_key,earned_at);
revoke all on sim_access.login_attempt,sim_access.login,sim_access.reward from public,anon,authenticated,service_role;
alter table sim_access.login_attempt enable row level security;
alter table sim_access.login enable row level security;
alter table sim_access.reward enable row level security;

-- Use the currently published program even when replaying an earlier year.
create function sim_access.rules_for(c bigint)
returns setof public.hommio_brand_action language sql stable set search_path='' as $$
 select a.* from public.hommio_brand_action a join public.hommio_action_def d on d.key=a.action_key and d.active
 where a.customer_id=c and a.enabled and a.points>0
 and coalesce(a.earning_points_published_at,a.shopping_points_published_at)<=now()
 and not exists(select from public.hommio_points_provider p where p.customer_id=c and p.provider='toki')
$$;

create function sim_access.open_progress(c bigint,card_sn text,at_time timestamptz)
returns int language sql stable set search_path='' as $$
 select least(4,count(distinct case when public.hommio_monthly_open_unit(at_time)='days'
   then (a.simulated_at at time zone 'America/New_York')::date::text else a.id::text end))::int
 from sim_access.visit v join sim_access.action a on a.visit_id=v.id
 where v.customer_id=c and v.sn=card_sn and a.name='events.open_card'
 and a.simulated_at between date_trunc('month',at_time,'America/New_York') and at_time
$$;
create index sim_reward_opens on sim_access.action(visit_id,simulated_at,id) where name='events.open_card';

-- Called only after the owning server has verified the action. No points from passive observations.
create function sim_access.settle() returns trigger language plpgsql set search_path='' as $$
declare v sim_access.visit; r public.hommio_brand_action; k text; keys text[];
 at_time timestamptz:=new.simulated_at;
 day_key date:=(new.simulated_at at time zone 'America/New_York')::date;
 monthly text:=to_char(day_key,'YYYY-MM'); basis text; total bigint; today int; grant_points int;
begin
 select * into strict v from sim_access.visit where id=new.visit_id;
 if not exists(select from public.hommio_card_context(v.sn) c where c.channel='dtc' and c.customer_id=v.customer_id) then return new;end if;
 insert into sim_access.household(customer_id,sn) values(v.customer_id,v.sn) on conflict do nothing;
 perform 1 from sim_access.household where customer_id=v.customer_id and sn=v.sn for update;
 case new.name
 when 'events.open_card' then
   keys:=array['open_card'];
   if not exists(select from sim_access.action a join sim_access.visit visit on visit.id=a.visit_id
     where visit.sn=v.sn and visit.customer_id=v.customer_id and a.name=new.name and a.id<>new.id)
     and exists(select from sim_access.rules_for(v.customer_id) where action_key='first_nfc_tap')
     then keys:=array['first_nfc_tap']; end if;
   if sim_access.open_progress(v.customer_id,v.sn,at_time)>=4 then keys:=keys||array['monthly_nfc_goal'];end if;
 when 'shopping.batch' then
   if not exists(select from jsonb_array_elements(new.attributes->'changes') d where d->>'action'='add') then return new;end if;
   keys:=array['add_shopping_item'];
 when 'recipe.read' then keys:=array['complete_recipe'];
 when 'account.connected' then keys:=array['connect_shopify'];
 else return new;
 end case;
 foreach k in array keys loop
   select * into r from sim_access.rules_for(v.customer_id) where action_key=k;
   if not found then continue;end if;
   basis:=case k when 'monthly_nfc_goal' then monthly when 'complete_recipe' then new.attributes->>'recipeId'
     when 'first_nfc_tap' then 'once' when 'connect_shopify' then 'once'
     when 'open_card' then day_key::text else new.id::text end;
   if basis is null or exists(select from sim_access.reward a where a.customer_id=v.customer_id and a.sn=v.sn
     and action_key=k and (a.subject=basis or a.event_id=new.id)) then continue;end if;
   select coalesce(sum(points),0),count(*) filter(where (earned_at at time zone 'America/New_York')::date=day_key)
   into total,today from sim_access.reward where customer_id=v.customer_id and sn=v.sn and action_key=k;
   if today>=coalesce(r.max_completions_per_day,case when k in ('open_card','add_shopping_item') then 1 end) then continue;end if;
   grant_points:=least(r.points,r.max_points-total);
   if grant_points>0 then
     insert into sim_access.reward values(v.customer_id,v.sn,k,new.id,basis,at_time,grant_points);
     update sim_access.household set points=points+grant_points where customer_id=v.customer_id and sn=v.sn;
   end if;
 end loop;
 return new;
end $$;

create trigger sim_settle after insert on sim_access.action for each row
 when (new.name in ('events.open_card','shopping.batch','recipe.read','account.connected')) execute function sim_access.settle();

create function sim_access.tasks(v sim_access.visit, at_time timestamptz, connected boolean)
returns jsonb language sql stable set search_path='' as $$
 with dates as (
   select (at_time at time zone 'America/New_York')::date d,
     date_trunc('month',at_time at time zone 'America/New_York') m,
     public.hommio_monthly_open_unit(at_time) unit
 ), rule as (
   select a.*, d.*, stats.*, case when action_key='monthly_nfc_goal' then sim_access.open_progress(v.customer_id,v.sn,at_time) end progress
   from sim_access.rules_for(v.customer_id) a cross join dates d
   cross join lateral (
     select coalesce(sum(h.points),0) total,
       count(*) filter(where (h.earned_at at time zone 'America/New_York')::date=d.d) today,
       bool_or(date_trunc('month',h.earned_at at time zone 'America/New_York')=d.m) same_month
     from sim_access.reward h where h.customer_id=v.customer_id and h.sn=v.sn and h.action_key=a.action_key
   ) stats where a.action_key in ('first_nfc_tap','monthly_nfc_goal','open_card','add_shopping_item','complete_recipe','connect_shopify','purchase_completed')
 ), classified as (
   select r.*,case
    when action_key='monthly_nfc_goal' and same_month then 'limited'
    when (action_key in ('first_nfc_tap','connect_shopify') and total>0) or total>=max_points then 'completed'
    when action_key='connect_shopify' and connected then 'completed'
    when action_key='purchase_completed' and not connected then 'needs_account'
    when today>=coalesce(max_completions_per_day,case when action_key in ('open_card','add_shopping_item') then 1 end) then 'limited'
    else 'available' end task_state
   from rule r
 )
 select jsonb_build_object('provider','hommio','state','ready','tasks',coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
  'key',action_key,'state',task_state,'points',greatest(0,least(points,max_points-total)),
  'target',case when progress is not null then 4 end,'unit',case when progress is not null then unit end,'progress',progress,
  'productId',case when action_key='purchase_completed' then (select product_id from public.hommio_purchase_offer(v.sn) limit 1) end,
  'nextEligibleAt',case when task_state='limited' and progress is not null then (m+interval '1 month') at time zone 'America/New_York'
      when task_state='limited' or (unit='days' and progress is not null and exists(
        select from sim_access.visit vis join sim_access.action a on a.visit_id=vis.id
        where vis.customer_id=v.customer_id and vis.sn=v.sn and a.name='events.open_card'
        and (a.simulated_at at time zone 'America/New_York')::date=d and a.simulated_at<=at_time))
      then (d+1)::timestamp at time zone 'America/New_York' end)) order by action_key),'[]'::jsonb))
 from classified where action_key<>'purchase_completed' or exists(select from public.hommio_purchase_offer(v.sn))
$$;

-- Service only. OAuth uses wall time. The credential is bound to browser, device, store and card.
create function public.hommio_sim_features(operation text,args jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v sim_access.visit; attempt sim_access.login_attempt; identity_key text;
 shop text; signed_in boolean; elapsed bigint:=coalesce((args->>'ms')::bigint,0);
begin
 if operation='consume' then
   delete from sim_access.login_attempt where state_hash=args->>'state_hash' and browser_hash=args->>'browser_hash'
     and expires_at>clock_timestamp() returning * into attempt;
   if not found then return null;end if;
   select * into v from sim_access.visit where id=attempt.visit_id;
   v:=sim_access.active_visit(v.sn,v.token);
   if v.id is null then return null;end if;
   return jsonb_build_object('customer_id',v.customer_id,'sn',v.sn,'shop_domain',attempt.shop_domain,
     'verifier',attempt.verifier,'visit_token',v.token);
 end if;
 v:=sim_access.active_visit(args->>'sn',(args->>'token')::uuid);
 if v.id is null then return null;end if;
 identity_key:=encode(sha256(convert_to(jsonb_build_array(v.customer_id,v.sn,v.device_id,v.generation)::text,'utf8')),'hex');
 if operation='context' then return jsonb_build_object('key',identity_key,'customer',v.customer_id); end if;
 if elapsed<0 or elapsed>extract(epoch from clock_timestamp()-v.received_at)*1000+5000 then raise invalid_parameter_value;end if;
 select lower(shop_domain) into shop from public.customer_shopify_config where customer_id=v.customer_id and status='active' limit 1;
 if operation='start' then
   if shop is null or shop is distinct from lower(args->>'shop_domain') then return null;end if;
   delete from sim_access.login_attempt where expires_at<=clock_timestamp();
   insert into sim_access.login_attempt values(args->>'state_hash',args->>'browser_hash',args->>'verifier',
     v.id,shop,clock_timestamp()+interval '10 minutes');
   return jsonb_build_object('started',true);
 end if;
 if operation='bind' then
   if shop is null or shop is distinct from lower(args->>'shop_domain') or nullif(args->>'customer','') is null then return null;end if;
   insert into sim_access.login values(args->>'hash',v.customer_id,v.sn,v.device_id,v.generation,shop,args->>'customer',clock_timestamp()+interval '7 days')
    on conflict(customer_id,sn,device_id,generation) do update set token_hash=excluded.token_hash,
      shop_domain=excluded.shop_domain,shopify_customer_id=excluded.shopify_customer_id,expires_at=excluded.expires_at;
   insert into sim_access.action(visit_id,id,name,attributes,simulated_at,client_executed_at)
     values(v.id,gen_random_uuid(),'account.connected','{}',v.simulated_at+(clock_timestamp()-v.received_at),clock_timestamp());
   return jsonb_build_object('key',identity_key);
 end if;
 if operation='disconnect' then
   delete from sim_access.login where customer_id=v.customer_id and sn=v.sn and device_id=v.device_id and generation=v.generation
     and token_hash=args->>'hash';
   if found then
     insert into sim_access.action(visit_id,id,name,attributes,simulated_at,client_executed_at)
       values(v.id,gen_random_uuid(),'account.disconnected','{}',v.simulated_at+elapsed*interval '1 millisecond',clock_timestamp());
   end if;
   return jsonb_build_object('connected',false);
 end if;
 signed_in:=exists(select from sim_access.login l where l.customer_id=v.customer_id and l.sn=v.sn and l.device_id=v.device_id
   and l.generation=v.generation and l.token_hash=args->>'hash' and l.shop_domain=shop and l.expires_at>clock_timestamp());
 if operation='me' then return jsonb_build_object('connected',signed_in);end if;
 if operation='earn-actions' then
   if exists(select from public.hommio_points_provider where customer_id=v.customer_id and provider='toki') then
     return jsonb_build_object('provider','toki','state','guest','tasks','[]'::jsonb);
   end if;
   return sim_access.tasks(v,v.simulated_at+elapsed*interval '1 millisecond',signed_in);
 end if;
 raise invalid_parameter_value;
end $$;
revoke all on function public.hommio_sim_features(text,jsonb) from public,anon,authenticated;
grant execute on function public.hommio_sim_features(text,jsonb) to service_role;
revoke all on function sim_access.rules_for(bigint),sim_access.open_progress(bigint,text,timestamptz),
 sim_access.settle(),sim_access.tasks(sim_access.visit,timestamptz,boolean) from public,anon,authenticated,service_role;

-- Preserve the reward applied by the recipe trigger. Keep the existing atomic claim.
create or replace function sim_access.apply_action(p_sn text,p_token uuid,p_id uuid,p_ms bigint,p_name text,p_data jsonb,p_executed timestamptz)
returns jsonb language plpgsql set search_path='' as $$
declare v sim_access.visit; h sim_access.household; prior sim_access.action; object_id text; cost integer;
begin
 v:=sim_access.active_visit(p_sn,p_token);
 if v.id is null then return null;end if;
 insert into sim_access.household(customer_id,sn) values(v.customer_id,v.sn) on conflict do nothing;
 select * into strict h from sim_access.household where customer_id=v.customer_id and sn=v.sn for update;
 select * into prior from sim_access.action where visit_id=v.id and id=p_id and name=p_name;
 if found then
  if prior.attributes is distinct from p_data then raise exception 'Operation conflict' using errcode='22023';end if;
  return prior.attributes;
 end if;
 if p_name='community.save' then
  object_id:=(p_data->>'postId')::uuid::text;
  if (p_data->>'saved')::boolean then h.saved:=h.saved||jsonb_build_object(object_id,true);
  else h.saved:=h.saved-object_id; end if;
 elsif p_name='recipe.read' then
  if not exists(select from sim_access.action where visit_id=v.id and id=p_id
     and name='operation.recipe_attempt' and attributes->>'recipe_id'=p_data->>'recipeId'
     and clock_timestamp()>=received_at+interval '5 seconds') then
    raise invalid_parameter_value;
  end if;
 elsif p_name='survey.submit' then
  object_id:=(p_data->>'surveyId')::uuid::text;
  if h.surveys ? object_id or not exists(select from public.hommio_survey where customer_id=v.customer_id and id=object_id::uuid
    and points=(p_data->>'points')::integer) or not coalesce(public.hommio_valid_survey_answers(object_id::uuid,p_data->'answers'),false) then
    raise exception 'Invalid or repeated submission' using errcode='22023';
  end if;
  h.surveys:=h.surveys||jsonb_build_object(object_id,p_id);
  h.points:=h.points+(p_data->>'points')::integer;
 elsif p_name='coupon.claim' then
  object_id:=(p_data->>'id')::uuid::text;
  cost:=(p_data->>'threshold')::integer;
  if h.tickets ? object_id or cost is null or cost<0 or (p_data->>'expiresAt')::timestamptz<=v.simulated_at+p_ms*interval '1 millisecond' or h.points<cost then raise exception 'Offer unavailable' using errcode='22023';end if;
  h.tickets:=h.tickets||jsonb_build_object(object_id,p_data);
  h.points:=h.points-cost;
 else raise invalid_parameter_value;
 end if;
 perform public.hommio_sim_observe(p_sn,p_token,p_id,p_ms,p_name,p_data,p_executed);
 update sim_access.household set saved=h.saved,points=case when p_name='recipe.read' then household.points else h.points end,tickets=h.tickets,surveys=h.surveys
 where customer_id=v.customer_id and sn=v.sn;
 return p_data;
end $$;

-- One canonical row for a logical event, preferring the observation envelope if the legacy event shares its ID.
-- Operations such as shopping.batch are receipts, not a second consumer event.
create or replace view sim_access.consumer_event with (security_invoker=true) as
with streams as (
 select 'simulation'::text as mode,v.customer_id,v.sn,v.device_id,v.id as visit_id,a.id,
   split_part(a.name,'.',2) as name,a.simulated_at as occurred_at,a.received_at,a.attributes as properties,
   (a.name like 'observation.%') as observed
 from sim_access.visit v join sim_access.action a on v.id=a.visit_id
 where a.name like 'events.%' or a.name like 'observation.%'
 union all
 select 'live',e.customer_id,e.sn,null::text,null::uuid,e.id,e.name,e.occurred_at,null::timestamptz,e.properties,false
 from public.hommio_event e where e.sn is not null
 union all
 select 'live',a.customer_id,s.sn,a.properties->>'browser',(a.properties->>'visit')::uuid,
   a.action_id,a.event_name,a.occurred_at,a.received_at,a.properties,true
 from hi.p0a_readable_action a join hi.subject s on (s.customer_id,s.id)=(a.customer_id,a.primary_subject)
 where a.environment='live'
)
select distinct on (mode,customer_id,sn,id,name) mode,customer_id,sn,device_id,visit_id,id,name,occurred_at,received_at,properties,mode='simulation' as simulation
from streams order by mode,customer_id,sn,id,name,observed desc,received_at nulls last;
revoke all on sim_access.consumer_event from public,anon,authenticated,service_role;

-- Use the server's visit clock for the ready flag and expired ticket history.
create or replace function sim_access.read_state(p_sn text,p_token uuid) returns jsonb
language plpgsql set search_path='' as $$
declare v sim_access.visit; h sim_access.household;
begin
 v:=sim_access.active_visit(p_sn,p_token);
 if v.id is null then return null; end if;
 select * into h from sim_access.household where customer_id=v.customer_id and sn=v.sn;
 return jsonb_build_object('saved',coalesce(h.saved,'{}'),'surveys',coalesce(h.surveys,'{}'),
   'tickets',coalesce(h.tickets,'{}'),'points',coalesce(h.points,0),'asOf',v.simulated_at+(clock_timestamp()-v.received_at));
end $$;
