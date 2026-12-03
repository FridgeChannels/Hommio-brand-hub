-- The wallet and analytics use service APIs; prevent direct client writes to scoring tables.
alter table public.hommio_brand_action enable row level security;
alter table public.hommio_event enable row level security;
alter table public.hommio_point_ledger enable row level security;
revoke all on public.hommio_brand_action,public.hommio_event,public.hommio_point_ledger from public,anon,authenticated;
grant select,insert,update,delete on public.hommio_brand_action,public.hommio_event,public.hommio_point_ledger to service_role;

alter table public.hommio_action_def add column if not exists toki_only boolean not null default false;

insert into public.hommio_action_def as definition (key,label) values
  ('purchase_cta_click','Purchase CTA Click'),
  ('complete_recipe','Content Completion'),
  ('connect_shopify','Shopify Integration'),
  ('first_nfc_tap','First NFC Tap'),
  ('monthly_nfc_goal','Tap at least 4 times per month')
on conflict (key) do update set toki_only=false where definition.toki_only;

create or replace function public.hommio_publish_points(p_customer bigint,p_actions jsonb,p_thresholds jsonb)
returns integer language plpgsql set search_path='' as $$
declare
  rule jsonb;
  action text;
  expected jsonb;
  desired jsonb;
  saved jsonb;
  next_enabled boolean;
  next_points integer;
  next_daily integer;
  threshold_count integer := 0;
begin
  if jsonb_typeof(p_actions) is distinct from 'array' or jsonb_typeof(p_thresholds) is distinct from 'array' then
    raise exception 'Choose earning rules and coupon thresholds to publish.' using errcode='22023';
  end if;
  if jsonb_array_length(p_actions) not between 1 and 9
    or exists (select from jsonb_array_elements(p_actions) a group by a->>'key' having count(*)>1)
  then raise exception 'Choose different supported earning rules.' using errcode='22023'; end if;

  perform pg_advisory_xact_lock(hashtextextended('hommio-points:' || p_customer::text,0));
  if exists(select from public.hommio_integration where customer_id=p_customer and provider='toki' and status='ready') then
    raise exception 'Points are managed by the connected loyalty provider.' using errcode='55000';
  end if;

  for rule in select a from jsonb_array_elements(p_actions) a order by a->>'key' loop
    action := rule->>'key';
    expected := rule->'expected';
    if action is null or action not in ('add_shopping_item','open_card','click_recommended_product','claim_coupon','purchase_cta_click','complete_recipe','connect_shopify','first_nfc_tap','monthly_nfc_goal')
      or jsonb_typeof(rule->'enabled') is distinct from 'boolean'
      or coalesce(jsonb_typeof(rule->'points'),'missing') not in ('number','null')
      or coalesce(jsonb_typeof(rule->'maxCompletionsPerDay'),'missing') not in ('number','null')
      or jsonb_typeof(expected) is distinct from 'object'
    then raise exception 'Check the earning rule.' using errcode='22023'; end if;
    next_enabled := (rule->>'enabled')::boolean;
    next_points := (rule->>'points')::integer;
    next_daily := (rule->>'maxCompletionsPerDay')::integer;
    if (next_enabled and next_points is null) or next_points < 0 or next_daily < 1
      or (action in ('first_nfc_tap','monthly_nfc_goal') and next_daily is not null) then
      raise exception 'Check the earning rate and daily limit.' using errcode='22023';
    end if;
    if not exists(select from public.hommio_action_def where key=action and active) then
      raise exception 'This earning rule is no longer available.' using errcode='55000';
    end if;

    select jsonb_build_object('enabled',a.enabled,'points',a.points,'maxCompletionsPerDay',a.max_completions_per_day)
      into saved from public.hommio_brand_action a
      where a.customer_id=p_customer and a.action_key=action for update;
    saved := coalesce(saved,'{"enabled":false,"points":null,"maxCompletionsPerDay":null}'::jsonb);
    desired := jsonb_build_object('enabled',next_enabled,'points',next_points,'maxCompletionsPerDay',next_daily);
    if saved<>expected and saved<>desired then
      raise exception 'An earning rule changed. Refresh and try again.' using errcode='55000';
    end if;

    if saved<>desired then
      insert into public.hommio_brand_action as existing
        (customer_id,action_key,enabled,points,max_completions_per_day,shopping_points_published_at,earning_points_published_at)
      values(p_customer,action,next_enabled,next_points,next_daily,
        case when action='add_shopping_item' then now() end,case when action<>'add_shopping_item' then now() end)
      on conflict(customer_id,action_key) do update
        set enabled=excluded.enabled,points=excluded.points,max_completions_per_day=excluded.max_completions_per_day,
          shopping_points_published_at=coalesce(excluded.shopping_points_published_at,existing.shopping_points_published_at),
          earning_points_published_at=coalesce(excluded.earning_points_published_at,existing.earning_points_published_at);
    end if;
  end loop;
  if jsonb_array_length(p_thresholds)>0 then
    threshold_count := public.hommio_publish_point_thresholds(p_customer,p_thresholds);
  end if;
  return jsonb_array_length(p_actions)+threshold_count;
end;
$$;
revoke all on function public.hommio_publish_points(bigint,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.hommio_publish_points(bigint,jsonb,jsonb) to service_role;

create or replace function public.hommio_settle_activity_points()
returns trigger language plpgsql set search_path='' as $$
declare
  action text := case when new.name='recommendation_click' then 'click_recommended_product' else new.name end;
  rule public.hommio_brand_action%rowtype;
  subject text := '';
  home jsonb;
  awarded integer;
  used integer;
  prior_total bigint;
  day_start timestamptz := date_trunc('day',new.occurred_at,'UTC');
begin
  select a.* into rule from public.hommio_brand_action a join public.hommio_action_def d on d.key=a.action_key
    where a.customer_id=new.customer_id and a.action_key=action
      and a.enabled and a.earning_points_published_at is not null and d.active;
  if not found then return new; end if;

  -- Serialize eligible attempts for one card and action, including those arriving from multiple phones.
  perform pg_advisory_xact_lock(hashtextextended(concat_ws(':','hommio-earn',new.customer_id,new.sn,action),0));
  if not exists(select from public.hommio_card_context(new.sn) c
      where c.customer_id=new.customer_id and c.channel='dtc')
    or exists(select from public.hommio_integration i
      where i.customer_id=new.customer_id and i.provider='toki' and i.status='ready')
  then return new; end if;

  if action in ('purchase_cta_click','complete_recipe','connect_shopify','first_nfc_tap','monthly_nfc_goal') and new.occurred_at < rule.earning_points_published_at then
    return new;
  end if;

  if action in ('click_recommended_product','purchase_cta_click') then
    subject := new.properties->>'product_id';
    if subject is null or subject !~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then return new; end if;
    if not exists(select from public.hommio_product p where p.id=subject::uuid
        and p.customer_id=new.customer_id and p.channel='dtc' and p.status is distinct from 'draft'
        and p.status is distinct from 'archived' and p.url ~* '^https://[^/?#[:space:]@]+([/?#]|$)')
    then return new; end if;
    if action='click_recommended_product' then
      home := public.hommio_home(new.sn);
      if not exists(select from jsonb_array_elements(home->'products') p where p->>'id'=subject)
        and not exists(select from jsonb_array_elements(home->'banners') b
          where b->>'destinationType'='product' and b->>'productId'=subject)
      then return new; end if;
    end if;
  elsif action='monthly_nfc_goal' then
    subject := to_char(new.occurred_at at time zone 'UTC','YYYY-MM');
  elsif action='complete_recipe' then
    subject := new.properties->>'recipe_id';
    if subject is null then return new; end if;
  elsif action='claim_coupon' then
    -- The wallet inserts this event after finalizing the shared or unique code assignment.
    select a.assignment_id::text into subject from public.hommio_coupon c
      join public.hommio_card k on k.customer_id=c.customer_id and k.sn=new.sn
      join public.fc_coupon_assignment a on a.customer_id=c.customer_id
        and a.campaign_id=c.campaign_id and a.magnet_id=k.magnet_id
      where c.id::text=new.properties->>'coupon_id' and c.customer_id=new.customer_id and c.channel='dtc'
        and a.assignment_reason='hommio_points_unlock';
    if subject is null then return new; end if;
  end if;

  select count(*) into used from public.hommio_event e
    where e.customer_id=new.customer_id and e.sn=new.sn and e.properties ? 'earning_action'
      and e.properties->>'earning_action'=action and e.occurred_at>=day_start and e.occurred_at<day_start+interval '24 hours';
  if (action='open_card' and used>0) or used>=rule.max_completions_per_day then return new; end if;
  if action<>'open_card' and exists(select from public.hommio_event e
    where e.customer_id=new.customer_id and e.sn=new.sn and e.properties ? 'earning_action'
      and e.properties->>'earning_action'=action and e.properties->>'earning_subject'=subject
      and (action in ('claim_coupon','complete_recipe','connect_shopify','first_nfc_tap','monthly_nfc_goal')
        or (e.occurred_at>=day_start and e.occurred_at<day_start+interval '24 hours')))
  then return new; end if;

  awarded := coalesce(rule.points,0);
  if rule.max_points is not null then
    select coalesce(sum(l.points),0) into prior_total from public.hommio_point_ledger l
      where l.customer_id=new.customer_id and l.sn=new.sn and l.action_key=action;
    awarded := greatest(0,least(awarded,rule.max_points::bigint-prior_total));
  end if;
  if awarded>0 then
    insert into public.hommio_point_ledger(customer_id,sn,action_key,points,created_at,operation_id)
      values(new.customer_id,new.sn,action,awarded,new.occurred_at,new.id);
  end if;
  update public.hommio_event set properties=new.properties||jsonb_build_object(
    'earning_action',action,'earning_subject',subject,'points_awarded',awarded,'operation_id',new.id)
    where id=new.id;
  return new;
end;
$$;
revoke all on function public.hommio_settle_activity_points() from public,anon,authenticated;

drop trigger hommio_activity_points on public.hommio_event;
create trigger hommio_activity_points after insert on public.hommio_event
for each row when (new.channel='dtc' and new.sn is not null
  and new.name in ('open_card','recommendation_click','claim_coupon','purchase_cta_click','complete_recipe','connect_shopify','first_nfc_tap','monthly_nfc_goal')
  and coalesce(new.properties->>'sample','false')<>'true')
execute function public.hommio_settle_activity_points();

-- One current attempt per card and published recipe. The browser must present the
-- server-issued attempt again after part of the recipe page has been visible for five seconds.
create table public.hommio_recipe_read_attempt (
  customer_id bigint not null,
  sn text not null,
  recipe_id uuid not null references public.hommio_recipe(id) on delete cascade,
  token uuid not null,
  started_at timestamptz not null,
  primary key(customer_id,sn,recipe_id),
  foreign key(customer_id,sn) references public.hommio_card(customer_id,sn) on delete cascade
);
alter table public.hommio_recipe_read_attempt enable row level security;
revoke all on public.hommio_recipe_read_attempt from public,anon,authenticated;
grant select,insert,update,delete on public.hommio_recipe_read_attempt to service_role;

create function public.hommio_record_recipe_read(p_sn text,p_recipe uuid,p_attempt uuid)
returns jsonb language plpgsql set search_path='' as $$
declare
  owner_id bigint;
  attempt uuid;
  started timestamptz;
begin
  select c.customer_id into owner_id from public.hommio_card_context(p_sn) c
    join public.hommio_recipe_channel r on r.customer_id=c.customer_id and r.channel=c.channel
      and r.recipe_id=p_recipe and r.enabled
    join public.hommio_recipe content on content.id=r.recipe_id
      and ((content.owner='brand' and content.customer_id=c.customer_id)
           or (content.owner='hommio' and content.customer_id is null))
    join public.hommio_brand_action a on a.customer_id=c.customer_id and a.action_key='complete_recipe'
      and a.enabled and a.earning_points_published_at is not null
    where c.channel='dtc';
  if owner_id is null then return null; end if;

  if p_attempt is null then
    if exists(select from public.hommio_event e where e.customer_id=owner_id and e.sn=p_sn
       and e.name='complete_recipe' and e.properties->>'earning_subject'=p_recipe::text) then
      return null;
    end if;
    attempt := gen_random_uuid();
    insert into public.hommio_recipe_read_attempt(customer_id,sn,recipe_id,token,started_at)
      values(owner_id,p_sn,p_recipe,attempt,clock_timestamp())
      on conflict(customer_id,sn,recipe_id) do update set token=excluded.token,started_at=excluded.started_at;
    return jsonb_build_object('attempt',attempt);
  end if;

  select a.started_at into started from public.hommio_recipe_read_attempt a
    where a.customer_id=owner_id and a.sn=p_sn and a.recipe_id=p_recipe and a.token=p_attempt for update;
  if started is null or clock_timestamp()<started+interval '5 seconds'
    or clock_timestamp()>started+interval '15 minutes' then return null; end if;
  delete from public.hommio_recipe_read_attempt where customer_id=owner_id and sn=p_sn and recipe_id=p_recipe;
  insert into public.hommio_event(customer_id,sn,channel,name,occurred_at,properties)
    values(owner_id,p_sn,'dtc','complete_recipe',clock_timestamp(),jsonb_build_object('recipe_id',p_recipe));
  return jsonb_build_object('completed',true);
end $$;
revoke all on function public.hommio_record_recipe_read(text,uuid,uuid) from public,anon,authenticated;
grant execute on function public.hommio_record_recipe_read(text,uuid,uuid) to service_role;

create function public.hommio_record_shopify_connection()
returns trigger language plpgsql set search_path='' as $$
begin
  if exists(select from public.hommio_brand_action a where a.customer_id=new.customer_id
      and a.action_key='connect_shopify' and a.enabled and a.earning_points_published_at is not null) then
    insert into public.hommio_event(customer_id,sn,channel,name,occurred_at,properties)
      select c.customer_id,c.sn,c.channel,'connect_shopify',clock_timestamp(),'{}'::jsonb
      from public.hommio_card_context(new.sn) c where c.customer_id=new.customer_id and c.channel='dtc';
  end if;
  return new;
end $$;
revoke all on function public.hommio_record_shopify_connection() from public,anon,authenticated;
create trigger hommio_record_shopify_connection after insert on public.hommio_device_session
  for each row execute function public.hommio_record_shopify_connection();


create index hommio_event_card_open_history_idx on public.hommio_event(customer_id,sn,occurred_at,id)
  where channel='dtc' and name='open_card' and coalesce(properties->>'sample','false')<>'true';

-- Preserve the raw open for activity counts. Each qualifying rule emits its own award event.
create function public.hommio_record_tap_earning_events()
returns trigger language plpgsql set search_path='' as $$
declare
  month_utc timestamp := date_trunc('month', new.occurred_at at time zone 'UTC');
  month_key text := to_char(month_utc,'YYYY-MM');
begin
  if not exists(select from public.hommio_brand_action a where a.customer_id=new.customer_id
      and a.action_key in ('first_nfc_tap','monthly_nfc_goal') and a.enabled
      and a.earning_points_published_at<=new.occurred_at)
    or not exists(select from public.hommio_card_context(new.sn) c
      where c.customer_id=new.customer_id and c.channel='dtc')
    or exists(select from public.hommio_integration i
      where i.customer_id=new.customer_id and i.provider='toki' and i.status='ready')
  then return new; end if;

  perform pg_advisory_xact_lock(hashtextextended(concat_ws(':','hommio-tap',new.customer_id,new.sn),0));

  insert into public.hommio_event(customer_id,sn,channel,name,occurred_at,properties)
  select new.customer_id,new.sn,'dtc',rules.action_key,new.occurred_at,
    jsonb_build_object('tap_event_id',new.id)
  from (values ('first_nfc_tap',''),('monthly_nfc_goal',month_key)) rules(action_key,subject)
  join public.hommio_brand_action a on a.customer_id=new.customer_id and a.action_key=rules.action_key
    and a.enabled and a.earning_points_published_at<=new.occurred_at
  join public.hommio_action_def d on d.key=a.action_key and d.active
  where not exists(select from public.hommio_event earned
    where earned.customer_id=new.customer_id and earned.sn=new.sn and earned.name=rules.action_key
      and earned.properties ? 'earning_action' and earned.properties->>'earning_action'=rules.action_key
      and earned.properties->>'earning_subject'=rules.subject)
    and case rules.action_key when 'first_nfc_tap' then
      not exists(select from public.hommio_event opened
        where opened.customer_id=new.customer_id and opened.sn=new.sn and opened.channel='dtc' and opened.name='open_card'
          and (opened.occurred_at,opened.id)<(new.occurred_at,new.id)
          and coalesce(opened.properties->>'sample','false')<>'true')
    else
      (select count(*) from (
        select from public.hommio_event opened
        where opened.customer_id=new.customer_id and opened.sn=new.sn and opened.channel='dtc' and opened.name='open_card'
          and opened.occurred_at>=(month_utc at time zone 'UTC')
          and (opened.occurred_at,opened.id)<=(new.occurred_at,new.id)
          and coalesce(opened.properties->>'sample','false')<>'true'
        limit 4
      ) qualifying)=4
    end;
  return new;
end $$;
revoke all on function public.hommio_record_tap_earning_events() from public,anon,authenticated;
create trigger hommio_tap_earning_events after insert on public.hommio_event
  for each row when (new.name='open_card' and new.channel='dtc' and new.sn is not null
    and coalesce(new.properties->>'sample','false')<>'true')
  execute function public.hommio_record_tap_earning_events();

-- Use the same clock for rule publication and a registered browser opening.
create function public.hommio_record_card_open(p_customer bigint,p_sn text,p_event uuid)
returns void language sql set search_path='' as $$
  insert into public.hommio_event(id,customer_id,sn,channel,name,occurred_at,properties)
    select p_event,c.customer_id,c.sn,c.channel,'open_card',clock_timestamp(),jsonb_build_object('source','registered_card')
    from public.hommio_card_context(p_sn) c where c.customer_id=p_customer
    on conflict(id) do nothing;
$$;
revoke all on function public.hommio_record_card_open(bigint,text,uuid) from public,anon,authenticated;
grant execute on function public.hommio_record_card_open(bigint,text,uuid) to service_role;
