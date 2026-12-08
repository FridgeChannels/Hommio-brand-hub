alter table public.hommio_community_setting add column discovery_next jsonb;

alter function public.hommio_save_community_discovery(bigint,integer,jsonb,boolean,integer)
  set schema hommio_discovery_worker_private;
alter function public.hommio_worker_begin_daily_community(bigint,integer)
  set schema hommio_discovery_worker_private;

create function public.hommio_save_community_discovery(
  p_customer bigint, p_revision integer, p_criteria jsonb, p_start boolean, p_prompt_version integer
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  setting public.hommio_community_setting%rowtype;
begin
  if p_start is distinct from false then return jsonb_build_object('error', 'settings_only'); end if;
  select * into setting from public.hommio_community_setting
    where customer_id = p_customer and channel = 'dtc' and enabled for update;
  if not found then return jsonb_build_object('error', 'authorization'); end if;
  if setting.discovery_revision is distinct from p_revision then return jsonb_build_object('error', 'revision'); end if;
  if exists (
    select from public.hommio_community_discovery_run r
    where (r.customer_id,r.channel) = (setting.customer_id,setting.channel)
      and r.scheduled_on is not null and r.status = 'running' and r.lease_until > clock_timestamp()
  ) then
    return jsonb_build_object('error', 'running');
  end if;
  if setting.discovery_next is not null then return jsonb_build_object('error', 'scheduled'); end if;
  return hommio_discovery_worker_private.hommio_save_community_discovery(
    p_customer,p_revision,p_criteria,p_start,p_prompt_version);
end $$;

create function public.hommio_save_next_community_discovery(
  p_customer bigint, p_revision integer, p_next_revision integer, p_criteria jsonb
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  setting public.hommio_community_setting%rowtype;
  today date := (statement_timestamp() at time zone 'Asia/Shanghai')::date;
  previous_next integer;
  effective_on date;
  scheduled jsonb;
begin
  select * into setting from public.hommio_community_setting
    where customer_id = p_customer and channel = 'dtc' and enabled for update;
  if not found then return jsonb_build_object('error', 'authorization'); end if;
  previous_next := (setting.discovery_next->>'revision')::integer;
  if setting.discovery_revision is distinct from p_revision or previous_next is distinct from p_next_revision then
    return jsonb_build_object('error', 'revision');
  end if;
  if not hommio_discovery_worker_private.searchable(p_criteria) then
    return jsonb_build_object('error', 'criteria');
  end if;
  if setting.discovery_next is null and not exists (
    select from public.hommio_community_discovery_run r
    where (r.customer_id,r.channel) = (setting.customer_id,setting.channel)
      and r.started_at is not null
      and (r.scheduled_on = today or (r.status = 'running' and r.lease_until > clock_timestamp()))
  ) then
    return jsonb_build_object('error', 'no_daily_run');
  end if;

  effective_on := coalesce((setting.discovery_next->>'effectiveOn')::date,today+1);
  scheduled := jsonb_build_object(
    'criteria',p_criteria,'effectiveOn',effective_on,'revision',greatest(p_revision,previous_next)+1);
  update public.hommio_community_setting set discovery_next = scheduled
    where (customer_id,channel) = (setting.customer_id,setting.channel);
  return jsonb_build_object('criteria',setting.discovery_criteria,'revision',setting.discovery_revision,'nextRules',scheduled);
end $$;

create or replace function public.hommio_worker_daily_community_settings(
  p_after_customer bigint default 0, p_target_customer bigint default null
)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  today date := (statement_timestamp() at time zone 'Asia/Shanghai')::date;
begin
  return coalesce((select jsonb_agg(jsonb_build_object('customerId',s.customer_id,
      'revision',s.revision,'criteria',s.criteria) order by s.customer_id)
    from (
      select rules.customer_id, rules.revision, rules.criteria
      from (
        select s.customer_id,
          case when (s.discovery_next->>'effectiveOn')::date <= today
            then (s.discovery_next->>'revision')::integer else s.discovery_revision end as revision,
          case when (s.discovery_next->>'effectiveOn')::date <= today
            then s.discovery_next->'criteria' else s.discovery_criteria end as criteria
        from public.hommio_community_setting s
        where s.channel = 'dtc' and s.enabled and s.customer_id > p_after_customer
          and (p_target_customer is null or s.customer_id = p_target_customer)
          and not exists (select from public.hommio_community_discovery_run r
            where (r.customer_id,r.channel,r.scheduled_on) = (s.customer_id,s.channel,today)
              and r.status = 'completed')
      ) rules
      where hommio_discovery_worker_private.searchable(rules.criteria)
      order by rules.customer_id limit 50
    ) s), '[]'::jsonb);
end $$;

create function public.hommio_worker_begin_daily_community(p_customer bigint, p_revision integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  setting public.hommio_community_setting%rowtype;
  today date := (statement_timestamp() at time zone 'Asia/Shanghai')::date;
  use_next boolean;
  claimed jsonb;
begin
  select * into setting from public.hommio_community_setting
    where customer_id = p_customer and channel = 'dtc' and enabled for update;
  if not found then return jsonb_build_object('error', 'authorization'); end if;
  use_next := coalesce((setting.discovery_next->>'effectiveOn')::date <= today,false);
  if p_revision is distinct from (case when use_next then (setting.discovery_next->>'revision')::integer else setting.discovery_revision end) then
    return jsonb_build_object('error', 'revision');
  end if;

  claimed := hommio_discovery_worker_private.hommio_worker_begin_daily_community(p_customer,setting.discovery_revision);
  if use_next and claimed->>'status' = 'running' then
    update public.hommio_community_setting
      set discovery_revision = p_revision, discovery_criteria = setting.discovery_next->'criteria', discovery_next = null
      where (customer_id,channel) = (setting.customer_id,setting.channel);
    update public.hommio_community_discovery_run
      set criteria_revision = p_revision, criteria = setting.discovery_next->'criteria'
      where id = (claimed->>'runId')::uuid;
  end if;
  return claimed;
end $$;

create or replace function public.hommio_worker_finish_daily_community(
  p_customer bigint, p_revision integer, p_posts jsonb, p_failed boolean default false
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  claimed jsonb := public.hommio_worker_begin_daily_community(p_customer,p_revision);
begin
  if claimed->>'status' is distinct from 'running' then return claimed; end if;
  return public.hommio_worker_complete_daily_community(
    (claimed->>'runId')::uuid,(claimed->>'lease')::uuid,p_posts,p_failed);
end $$;

revoke all on function
  hommio_discovery_worker_private.hommio_save_community_discovery(bigint,integer,jsonb,boolean,integer),
  hommio_discovery_worker_private.hommio_worker_begin_daily_community(bigint,integer),
  public.hommio_save_community_discovery(bigint,integer,jsonb,boolean,integer),
  public.hommio_save_next_community_discovery(bigint,integer,integer,jsonb),
  public.hommio_worker_begin_daily_community(bigint,integer)
  from public, anon, authenticated, service_role;
grant execute on function public.hommio_save_community_discovery(bigint,integer,jsonb,boolean,integer),
  public.hommio_save_next_community_discovery(bigint,integer,integer,jsonb),
  public.hommio_worker_begin_daily_community(bigint,integer) to service_role;

notify pgrst, 'reload schema';
