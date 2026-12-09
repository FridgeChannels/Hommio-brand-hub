-- Survey reward changes and ordinary earning rules can be saved in one transaction.
create function public.hommio_survey_reward_state(s public.hommio_survey, at_time timestamptz)
returns table(phase text, editable boolean) language sql stable set search_path='' as $$
  with lifecycle as (
    select case
      when s.lifecycle_state='draft' then 'Draft'
      when s.ends_at<=at_time then 'Ended'
      when s.lifecycle_state='paused' then 'Paused'
      when s.starts_at is null then 'Unscheduled'
      when s.starts_at>at_time then 'Upcoming'
      else 'Active'
    end as phase
  )
  select phase, phase in ('Draft','Paused','Unscheduled','Upcoming')
    and not exists(select from public.hommio_survey_response r where r.survey_id=s.id)
    and not exists(select from public.hommio_campaign_survey_completion c
      where (c.survey_id,c.customer_id,c.channel)=(s.id,s.customer_id,s.channel))
  from lifecycle;
$$;

create function public.hommio_points_survey_rewards(p_customer bigint)
returns jsonb language sql stable set search_path='' as $$
  with shop as (
    select i.toki_shop_domain from public.hommio_integration i
    join public.customer_shopify_config c on (c.customer_id,c.shop_domain,c.status)=(i.customer_id,i.toki_shop_domain,'active')
    where i.customer_id=p_customer and i.provider='toki' and i.status='ready'
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',s.id,'title',s.title,'revision',s.revision,'phase',state.phase,'editable',state.editable,
    'points',s.points,'maxPoints',s.max_points,'tokiSync',toki.sync_status
  ) order by state.editable desc, coalesce(s.updated_at,s.starts_at) desc nulls last, s.id),'[]'::jsonb)
  from public.hommio_survey s
  cross join lateral public.hommio_survey_reward_state(s,statement_timestamp()) state
  left join public.hommio_toki_activity_rule toki on toki.customer_id=s.customer_id
    and toki.rule_key='survey:'||s.id and toki.shop_domain=(select toki_shop_domain from shop)
  where s.customer_id=p_customer and s.channel='dtc';
$$;

create function public.hommio_save_points_survey_rewards(p_customer bigint,p_actions jsonb,p_rewards jsonb,p_toki boolean)
returns jsonb language plpgsql set search_path='' as $$
declare
  change record;
  existing public.hommio_survey%rowtype;
  affected integer := 0;
begin
  if jsonb_typeof(p_actions) is distinct from 'array' or jsonb_typeof(p_rewards) is distinct from 'array'
    or p_toki is null then
    raise exception 'Check the earning rules and survey rewards.' using errcode='22023';
  end if;
  if jsonb_array_length(p_rewards)=0
    or exists(select from jsonb_array_elements(p_rewards) item
      where coalesce(jsonb_typeof(item->'points'),'missing') not in ('number','null')
        or coalesce(jsonb_typeof(item->'maxPoints'),'missing') not in ('number','null'))
    or exists(select from jsonb_to_recordset(p_rewards) x(id uuid,revision integer,points integer,"maxPoints" integer)
      where id is null or revision is null or revision<0 or points<=0 or "maxPoints"<0
        or (points is null and "maxPoints" is not null))
    or exists(select from jsonb_to_recordset(p_rewards) x(id uuid) group by id having count(*)>1)
  then raise exception 'Check the survey rewards.' using errcode='22023'; end if;

  -- The Survey editor, consumer submissions and Campaign submissions share this lock.
  perform pg_advisory_xact_lock(hashtextextended('hommio_campaign:'||p_customer::text,0));

  for change in select * from jsonb_to_recordset(p_rewards) x(id uuid,revision integer,points integer,"maxPoints" integer) order by id loop
    select s.* into existing from public.hommio_survey s
      where (s.id,s.customer_id,s.channel)=(change.id,p_customer,'dtc') for update;
    if not found or not (select editable from public.hommio_survey_reward_state(existing,clock_timestamp())) then
      raise exception 'A survey is no longer editable. Refresh Points to see its current reward.' using errcode='55000';
    end if;
    if (existing.points,existing.max_points) is distinct from (change.points,change."maxPoints") then
      if existing.revision is distinct from change.revision then
        raise exception 'A survey changed. Refresh Points before saving its reward.' using errcode='55000';
      end if;
      if public.hommio_toki_program(p_customer,'dtc') and change."maxPoints" % change.points <> 0 then
        raise exception 'Toki requires the survey maximum to be a multiple of the points per submission.' using errcode='22023';
      end if;
      update public.hommio_survey set points=change.points,max_points=change."maxPoints" where id=existing.id;
    end if;
    affected := affected+1;
  end loop;

  if jsonb_array_length(p_actions)>0 then
    if p_toki then
      affected := affected+public.hommio_publish_program_points(p_customer,p_actions,'[]'::jsonb,true);
    else
      affected := affected+public.hommio_publish_points(p_customer,p_actions,'[]'::jsonb);
    end if;
  end if;
  return jsonb_build_object('updated',affected,'surveyRewards',public.hommio_points_survey_rewards(p_customer));
end;
$$;

revoke all on function public.hommio_survey_reward_state(public.hommio_survey,timestamptz),
  public.hommio_points_survey_rewards(bigint),public.hommio_save_points_survey_rewards(bigint,jsonb,jsonb,boolean) from public,anon,authenticated;
grant execute on function public.hommio_survey_reward_state(public.hommio_survey,timestamptz),
  public.hommio_points_survey_rewards(bigint),public.hommio_save_points_survey_rewards(bigint,jsonb,jsonb,boolean) to service_role;
