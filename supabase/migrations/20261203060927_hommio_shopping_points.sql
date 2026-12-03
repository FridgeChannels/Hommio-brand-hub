alter table public.hommio_brand_action
  add column max_completions_per_day integer check (max_completions_per_day > 0),
  add column shopping_points_published_at timestamptz;

alter table public.hommio_point_ledger add column operation_id uuid;
create index hommio_point_ledger_card_action_idx
  on public.hommio_point_ledger(customer_id,sn,action_key);
create index hommio_list_operation_add_day_idx
  on public.hommio_list_operation(customer_id,sn,created_at)
  where request->>1='add';

create function public.hommio_publish_points(p_customer bigint,p_actions jsonb,p_thresholds jsonb)
returns integer language plpgsql set search_path='' as $$
declare
  rule jsonb;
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
  if jsonb_array_length(p_actions)<>1 then
    raise exception 'Choose one supported earning rule.' using errcode='22023';
  end if;
  rule := p_actions->0;
  expected := rule->'expected';
  if rule->>'key' is distinct from 'add_shopping_item'
    or jsonb_typeof(rule->'enabled') is distinct from 'boolean'
    or coalesce(jsonb_typeof(rule->'points'),'missing') not in ('number','null')
    or coalesce(jsonb_typeof(rule->'maxCompletionsPerDay'),'missing') not in ('number','null')
    or jsonb_typeof(expected) is distinct from 'object'
  then raise exception 'Check the earning rule.' using errcode='22023'; end if;
  next_enabled := (rule->>'enabled')::boolean;
  next_points := (rule->>'points')::integer;
  next_daily := (rule->>'maxCompletionsPerDay')::integer;
  if (next_enabled and next_points is null) or next_points < 0 or next_daily < 1 then
    raise exception 'Check the earning rate and daily limit.' using errcode='22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('hommio-points:' || p_customer::text,0));
  if exists(select from public.hommio_integration where customer_id=p_customer and provider='toki' and status='ready') then
    raise exception 'Points are managed by the connected loyalty provider.' using errcode='55000';
  end if;
  if not exists(select from public.hommio_action_def where key='add_shopping_item' and active) then
    raise exception 'This earning rule is no longer available.' using errcode='55000';
  end if;

  select jsonb_build_object('enabled',enabled,'points',points,'maxCompletionsPerDay',max_completions_per_day)
    into saved from public.hommio_brand_action
    where customer_id=p_customer and action_key='add_shopping_item' for update;
  saved := coalesce(saved,'{"enabled":false,"points":null,"maxCompletionsPerDay":null}'::jsonb);
  desired := jsonb_build_object('enabled',next_enabled,'points',next_points,'maxCompletionsPerDay',next_daily);
  if saved<>expected and saved<>desired then
    raise exception 'An earning rule changed. Refresh and try again.' using errcode='55000';
  end if;

  if saved<>desired then
    insert into public.hommio_brand_action(customer_id,action_key,enabled,points,max_completions_per_day,shopping_points_published_at)
    values(p_customer,'add_shopping_item',next_enabled,next_points,next_daily,now())
    on conflict(customer_id,action_key) do update
      set enabled=excluded.enabled,points=excluded.points,max_completions_per_day=excluded.max_completions_per_day,
        shopping_points_published_at=excluded.shopping_points_published_at;
  end if;
  if jsonb_array_length(p_thresholds)>0 then
    threshold_count := public.hommio_publish_point_thresholds(p_customer,p_thresholds);
  end if;
  return 1+threshold_count;
end;
$$;
revoke all on function public.hommio_publish_points(bigint,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.hommio_publish_points(bigint,jsonb,jsonb) to service_role;

-- The list write holds the card lock and inserts an operation only on its first successful attempt.
create function public.hommio_settle_shopping_points()
returns trigger language plpgsql set search_path='' as $$
declare
  rule public.hommio_brand_action%rowtype;
  awarded integer := 0;
  prior_total bigint;
  day_start timestamptz := date_trunc('day',new.created_at,'UTC');
  managed_externally boolean;
begin
  if not exists(select from public.hommio_card_context(new.sn) c
      where c.customer_id=new.customer_id and c.channel='dtc') then return new; end if;
  select a.* into rule
    from public.hommio_brand_action a join public.hommio_action_def d on d.key=a.action_key
    where a.customer_id=new.customer_id and a.action_key='add_shopping_item' and a.enabled and d.active
      and a.shopping_points_published_at is not null;
  if not found then return new; end if;
  select exists(select from public.hommio_integration
    where customer_id=new.customer_id and provider='toki' and status='ready') into managed_externally;

  if managed_externally then
    insert into public.hommio_action_report(customer_id,sn,action_key,reported_at)
    values(new.customer_id,new.sn,rule.action_key,new.created_at);
  elsif rule.points>0 and (rule.max_completions_per_day is null or (
      select count(*) from public.hommio_list_operation op
      where op.customer_id=new.customer_id and op.sn=new.sn and op.request->>1='add'
        and op.created_at>=day_start and op.created_at<day_start+interval '24 hours'
        and op.operation_id<>new.operation_id) < rule.max_completions_per_day) then
    if rule.max_points is null then awarded := rule.points;
    else
      select coalesce(sum(points),0) into prior_total from public.hommio_point_ledger
      where customer_id=new.customer_id and sn=new.sn and action_key=rule.action_key;
      awarded := greatest(0,least(rule.points,rule.max_points::bigint-prior_total));
    end if;
    if awarded>0 then
      insert into public.hommio_point_ledger(customer_id,sn,action_key,points,created_at,operation_id)
      values(new.customer_id,new.sn,rule.action_key,awarded,new.created_at,new.operation_id);
    end if;
  end if;

  insert into public.hommio_event(customer_id,sn,channel,name,occurred_at,properties)
  values(new.customer_id,new.sn,'dtc',rule.action_key,new.created_at,
    jsonb_build_object('operation_id',new.operation_id,'item_id',new.request->>0,'points_awarded',awarded));
  return new;
end;
$$;
revoke all on function public.hommio_settle_shopping_points() from public,anon,authenticated;
create trigger hommio_list_operation_points after insert on public.hommio_list_operation
for each row when (new.request->>1='add') execute function public.hommio_settle_shopping_points();
