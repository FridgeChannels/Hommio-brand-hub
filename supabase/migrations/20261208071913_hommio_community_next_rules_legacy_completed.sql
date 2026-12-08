create or replace function public.hommio_save_next_community_discovery(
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
      and (
        (r.started_at is not null
          and (r.scheduled_on = today or (r.status = 'running' and r.lease_until > clock_timestamp())))
        or (r.scheduled_on = today and r.status = 'completed' and r.finished_at is not null)
      )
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

notify pgrst, 'reload schema';
