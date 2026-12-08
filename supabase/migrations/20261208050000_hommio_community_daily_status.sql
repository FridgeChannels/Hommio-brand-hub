alter table public.hommio_community_discovery_run add column started_at timestamptz;

create function public.hommio_worker_begin_daily_community(p_customer bigint, p_revision integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  started timestamptz := statement_timestamp();
  business_day date := (started at time zone 'Asia/Shanghai')::date;
  setting public.hommio_community_setting%rowtype;
  run public.hommio_community_discovery_run%rowtype;
begin
  select * into setting from public.hommio_community_setting
    where customer_id = p_customer and channel = 'dtc' and enabled for update;
  if not found then return jsonb_build_object('error', 'authorization'); end if;
  if setting.discovery_revision is distinct from p_revision then return jsonb_build_object('error', 'revision'); end if;
  if not hommio_discovery_worker_private.searchable(setting.discovery_criteria) then
    return jsonb_build_object('error', 'criteria');
  end if;

  update public.hommio_community_discovery_run
    set status = 'superseded', finished_at = lease_until, lease_token = null, lease_until = null
    where customer_id = p_customer and channel = 'dtc' and scheduled_on is not null
      and status = 'running' and lease_until <= started;
  if exists (select from public.hommio_community_discovery_run
      where customer_id = p_customer and channel = 'dtc' and status in ('queued', 'running')) then
    return jsonb_build_object('status', 'already_running');
  end if;

  insert into public.hommio_community_discovery_run as r
    (customer_id, criteria, criteria_revision, prompt_version, scheduled_on, status, attempts, started_at, lease_token, lease_until)
  values (p_customer, setting.discovery_criteria, p_revision, 2, business_day, 'running', 1, started,
          gen_random_uuid(), started + interval '15 minutes')
  on conflict (customer_id, channel, scheduled_on) where scheduled_on is not null
    do update set criteria = excluded.criteria, criteria_revision = excluded.criteria_revision,
      status = excluded.status, attempts = r.attempts + 1, started_at = excluded.started_at,
      finished_at = null, inserted_count = null, lease_token = excluded.lease_token, lease_until = excluded.lease_until
    where r.status in ('failed', 'superseded')
  returning * into run;
  if not found then return jsonb_build_object('status', 'already_completed'); end if;
  return jsonb_build_object('status', 'running', 'runId', run.id, 'lease', run.lease_token);
end $$;

create function public.hommio_worker_complete_daily_community(
  p_run uuid, p_lease uuid, p_posts jsonb, p_failed boolean default false
)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select from public.hommio_community_discovery_run where id = p_run and scheduled_on is not null) then
    return jsonb_build_object('error', 'lease');
  end if;
  perform hommio_discovery_worker_private.validate_posts(p_posts, p_failed);
  return public.hommio_finish_community_discovery(p_run, p_lease, p_posts, p_failed);
exception when check_violation then
  raise invalid_parameter_value using message = 'Invalid Community Discovery author profile';
end $$;

create function public.hommio_community_daily_status(p_customer bigint)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'status', case when latest.status = 'superseded' or latest.expired then 'interrupted' else latest.status end,
    'startedAt', latest.started_at,
    'finishedAt', case when latest.expired then latest.lease_until else latest.finished_at end,
    'insertedCount', latest.inserted_count,
    'rulesRevision', s.discovery_revision,
    'lastSuccessAt', (
      select r.finished_at from public.hommio_community_discovery_run r
      where (r.customer_id, r.channel) = (s.customer_id, s.channel)
        and r.scheduled_on is not null and r.status = 'completed'
      order by r.scheduled_on desc limit 1
    )
  )
  from public.hommio_community_setting s
  cross join lateral (
    select r.*, r.status = 'running' and r.lease_until <= statement_timestamp() as expired
    from public.hommio_community_discovery_run r
    where (r.customer_id, r.channel) = (s.customer_id, s.channel) and r.scheduled_on is not null
    order by r.scheduled_on desc limit 1
  ) latest
  where s.customer_id = p_customer and s.channel = 'dtc' and s.enabled
$$;

revoke all on function public.hommio_worker_begin_daily_community(bigint,integer),
  public.hommio_worker_complete_daily_community(uuid,uuid,jsonb,boolean),
  public.hommio_community_daily_status(bigint)
  from public, anon, authenticated, service_role;
grant execute on function public.hommio_worker_begin_daily_community(bigint,integer),
  public.hommio_worker_complete_daily_community(uuid,uuid,jsonb,boolean),
  public.hommio_community_daily_status(bigint) to service_role;

notify pgrst, 'reload schema';
