-- Existing surveys keep their date-based availability. New Brand Hub changes record a lifecycle explicitly.
alter table public.hommio_survey
  add column lifecycle_state text check (lifecycle_state in ('draft','scheduled','paused')),
  add column revision integer not null default 0,
  add column updated_at timestamptz,
  add column purpose text,
  add column internal_notes text,
  add column creation_key uuid,
  add constraint hommio_survey_creation_key_unique unique (customer_id, channel, creation_key);

create function public.hommio_touch_survey() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.revision := old.revision + 1;
  new.updated_at := now();
  return new;
end
$$;

create trigger hommio_touch_survey before update on public.hommio_survey
  for each row execute function public.hommio_touch_survey();

create function public.hommio_survey_target_options(p_customer bigint, p_channel text) returns jsonb
language sql stable set search_path = '' as $$
  with boxes as (
    select b.id, b.box_code
    from public.hommio_box b join public.hommio_order_channel o using (customer_id,order_id)
    where b.customer_id=p_customer and o.channel=p_channel
  ), observed as (
    select distinct d.dimension_key, d.value
    from public.hommio_dimension_value d
    join public.hommio_card c using (customer_id,sn)
    join boxes b on b.id=c.box_id
    where d.customer_id=p_customer and nullif(btrim(d.value),'') is not null
  ), choices as (
    select f.key, f.label, jsonb_agg(jsonb_build_object('value',o.value,'label',o.value) order by o.value) as options
    from observed o join public.hommio_dimension_def f on f.key=o.dimension_key
    where f.filterable and f.requires='always' and f.grain='sn' and p_channel=any(f.channels)
    group by f.key, f.label
    union all
    select 'batch','Batch',jsonb_agg(jsonb_build_object('value',id,'label',box_code) order by box_code,id) from boxes having count(*)>0
  )
  select coalesce(jsonb_agg(to_jsonb(choices) order by label,key),'[]'::jsonb) from choices
$$;

create function public.hommio_change_survey(
  p_customer bigint, p_channel text, p_action text, p_id uuid, p_revision integer, p_data jsonb
) returns jsonb language plpgsql set search_path = '' as $$
declare
  existing public.hommio_survey%rowtype;
  chosen public.hommio_survey%rowtype;
  new_id uuid := p_id;
  operation uuid;
  desired text;
  phase text;
  edited jsonb;
  rules jsonb;
  questions jsonb;
  title text;
  start_at timestamptz;
  end_at timestamptz;
  checked_at timestamptz;
begin
  if p_channel not in ('dtc','amazon') or p_channel is null
    or p_action not in ('save','copy','publish','withdraw','pause','resume') or p_action is null
    or jsonb_typeof(p_data) is distinct from 'object'
  then raise exception 'Invalid survey action' using errcode='22023'; end if;

  -- Use the lock already shared by wallet submissions and Campaign survey submissions.
  perform pg_advisory_xact_lock(hashtextextended('hommio_campaign:' || p_customer::text,0));
  checked_at := clock_timestamp();
  if p_action='copy' or (p_action='save' and p_id is null) then
    operation := (p_data->>'creationKey')::uuid;
    if operation is null then raise exception 'Missing survey creation key' using errcode='22023'; end if;
    select * into chosen from public.hommio_survey
      where (customer_id,channel,creation_key)=(p_customer,p_channel,operation);
    if found then return jsonb_build_object('id',chosen.id,'revision',chosen.revision); end if;
  end if;

  if p_id is not null then
    select * into existing from public.hommio_survey
      where (id,customer_id,channel)=(p_id,p_customer,p_channel) for update;
    if not found then raise exception 'Survey was not found in this channel' using errcode='P0002'; end if;
    if p_revision is distinct from existing.revision then
      raise exception 'This survey changed. Refresh it before trying again.' using errcode='55000';
    end if;
    phase := case
      when existing.lifecycle_state='draft' then 'draft'
      when existing.ends_at<=checked_at then 'ended'
      when existing.lifecycle_state='paused' then 'paused'
      when existing.starts_at is null or existing.ends_at is null then 'unscheduled'
      when existing.starts_at>checked_at then 'upcoming'
      else 'active'
    end;
  elsif p_action<>'save' then
    raise exception 'Missing survey' using errcode='22023';
  end if;

  if p_action='copy' then
    select coalesce(jsonb_agg(jsonb_build_object('kind',kind,'boxId',box_id,'dimensionKey',dimension_key,'value',value)),'[]'::jsonb)
      into rules from public.hommio_audience_rule
      where (customer_id,owner_type,owner_id)=(p_customer,'survey',p_id);
    select coalesce(jsonb_agg(jsonb_build_object('prompt',prompt,'required',required,'options',options) order by position,id),'[]'::jsonb)
      into questions from public.hommio_survey_question where survey_id=p_id;
    edited := public.hommio_save_survey(p_customer,null,p_channel,existing.title || ' (copy)',existing.starts_at,existing.ends_at,
      existing.points,existing.max_points,existing.repeat_days,rules,questions);
    new_id := (edited->>'id')::uuid;
    update public.hommio_survey set lifecycle_state='draft',purpose=existing.purpose,internal_notes=existing.internal_notes,
      creation_key=operation,updated_at=checked_at where id=new_id returning * into chosen;
  elsif p_action='save' then
    if p_id is not null and phase not in ('draft','unscheduled','paused') then
      raise exception 'This survey is read-only. Duplicate the survey to make changes.' using errcode='55000';
    end if;
    desired := case when phase='paused' then 'paused' else p_data->>'state' end;
    if desired is null or (desired not in ('draft','scheduled') and phase is distinct from 'paused') then
      raise exception 'Invalid survey state' using errcode='22023';
    end if;
    title := btrim(p_data->>'title');
    start_at := nullif(p_data->>'startsAt','')::timestamptz;
    end_at := nullif(p_data->>'endsAt','')::timestamptz;
    rules := p_data->'audience';
    questions := p_data->'questions';
    if nullif(title,'') is null or char_length(title)>300
      or (start_at is not null and end_at is not null and end_at<=start_at)
      or jsonb_typeof(rules) is distinct from 'array' or jsonb_typeof(questions) is distinct from 'array'
    then raise exception 'Check the survey name, schedule, questions and audience' using errcode='22023'; end if;

    if jsonb_array_length(questions)=0 or exists (
      select from jsonb_array_elements(questions) q
      where nullif(btrim(q->>'prompt'),'') is null or jsonb_typeof(q->'required') is distinct from 'boolean'
        or case when jsonb_typeof(q->'options')='array' then
          jsonb_array_length(q->'options')<2 or exists (
            select from jsonb_array_elements_text(q->'options') as a(value)
            group by btrim(a.value) having count(*)>1 or nullif(btrim(a.value),'') is null
          )
        else true end
    ) then raise exception 'Each question needs text and at least two unique options' using errcode='22023'; end if;

    edited := public.hommio_save_survey(p_customer,p_id,p_channel,title,start_at,end_at,
      (p_data->>'points')::integer,(p_data->>'maxPoints')::integer,coalesce((p_data->>'repeatDays')::integer,0),rules,questions);
    new_id := (edited->>'id')::uuid;
    update public.hommio_survey set lifecycle_state=desired,purpose=nullif(btrim(p_data->>'purpose'),''),
      internal_notes=nullif(btrim(p_data->>'notes'),''),creation_key=coalesce(creation_key,operation)
    where id=new_id returning * into chosen;
  else
    desired := case
      when p_action='publish' and phase in ('draft','unscheduled') then 'scheduled'
      when p_action='withdraw' and phase='upcoming' then 'draft'
      when p_action='pause' and phase='active' then 'paused'
      when p_action='resume' and phase='paused' and checked_at>=existing.starts_at then 'scheduled'
    end;
    if desired is null then
      raise exception 'This survey cannot change status from its current state.' using errcode='55000';
    end if;
    update public.hommio_survey set lifecycle_state=desired where id=new_id returning * into chosen;
  end if;

  if p_action='save' or desired='scheduled' then
    if exists (
      select from public.hommio_audience_rule r
      where (r.customer_id,r.owner_type,r.owner_id)=(p_customer,'survey',new_id)
        and not (
          r.kind='batch' and exists (
            select from public.hommio_box b join public.hommio_order_channel o using (customer_id,order_id)
            where (b.id,b.customer_id,o.channel)=(r.box_id,p_customer,p_channel)
          )
          or r.kind='dimension' and nullif(btrim(r.value),'') is not null and exists (
            select from public.hommio_dimension_def d where d.key=r.dimension_key and d.filterable
              and d.grain='sn' and d.requires='always' and p_channel=any(d.channels)
          )
        )
    ) then raise exception 'Choose audience conditions available to this brand and channel.' using errcode='22023'; end if;
  end if;
  if desired='scheduled' then
    if chosen.starts_at is null or chosen.ends_at is null or chosen.ends_at<=greatest(chosen.starts_at,checked_at) then
      raise exception 'Choose a valid start time and a future end time.' using errcode='22023';
    end if;
    if not exists (select from public.hommio_audience_rule where (customer_id,owner_type,owner_id)=(p_customer,'survey',new_id)) then
      raise exception 'Choose at least one audience condition.' using errcode='22023';
    end if;
    if not exists (select from public.hommio_survey_question where survey_id=new_id)
      or exists (select from public.hommio_survey_question q where survey_id=new_id
        and (nullif(btrim(q.prompt),'') is null or cardinality(q.options)<2 or exists (
          select from unnest(q.options) as a(value)
          group by btrim(a.value) having count(*)>1 or nullif(btrim(a.value),'') is null
        )))
    then raise exception 'Check the questions and answer options before publishing.' using errcode='22023'; end if;
  end if;
  return jsonb_build_object('id',chosen.id,'revision',chosen.revision);
end;
$$;

-- All submission writers, including previously opened Campaign forms, must honor the current state.
create function public.hommio_guard_survey_lifecycle_response() returns trigger
language plpgsql set search_path = '' as $$
declare state text;
begin
  select lifecycle_state into state from public.hommio_survey where id=new.survey_id for share;
  if state in ('draft','paused') then
    raise exception 'This survey is no longer available for this card.' using errcode='55000';
  end if;
  return new;
end;
$$;
create trigger hommio_guard_survey_lifecycle_response before insert on public.hommio_survey_response
  for each row execute function public.hommio_guard_survey_lifecycle_response();

revoke all on function public.hommio_change_survey(bigint,text,text,uuid,integer,jsonb), public.hommio_survey_target_options(bigint,text)
  from public, anon, authenticated;
grant execute on function public.hommio_change_survey(bigint,text,text,uuid,integer,jsonb), public.hommio_survey_target_options(bigint,text)
  to service_role;
revoke all on function public.hommio_touch_survey(), public.hommio_guard_survey_lifecycle_response()
  from public, anon, authenticated;

create or replace function public.hommio_earn_surveys(p_sn text, p_id uuid default null)
returns jsonb language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', s.id, 'title', s.title, 'questions', questions.items,
    'points', case when exists (
      select 1 from public.hommio_integration i
      where i.customer_id=c.customer_id and i.provider='toki' and i.status='ready'
    ) then 0 else greatest(0, least(coalesce(s.points,0), coalesce(s.max_points - awarded.total,s.points,0))) end
  ) order by s.ends_at,s.id), '[]'::jsonb)
  from public.hommio_card_context(p_sn) c
  join public.hommio_survey s on (s.customer_id,s.channel)=(c.customer_id,c.channel)
  cross join lateral (
    select jsonb_agg(jsonb_build_object('id',q.id,'prompt',q.prompt,'required',q.required,'options',q.options)
      order by q.position,q.id) as items
    from public.hommio_survey_question q where q.survey_id=s.id
  ) questions
  cross join lateral (
    select max(r.created_at) as latest from public.hommio_survey_response r where r.survey_id=s.id and r.sn=c.sn
  ) response
  cross join lateral (
    select coalesce(sum((e.properties->>'points_awarded')::integer),0) as total
    from public.hommio_event e where e.customer_id=c.customer_id and e.sn=c.sn and e.channel=c.channel
      and e.name='complete_survey' and e.properties->>'survey_id'=s.id::text
      and jsonb_typeof(e.properties->'points_awarded')='number'
  ) awarded
  where c.channel='dtc' and (p_id is null or s.id=p_id) and coalesce(s.lifecycle_state,'scheduled')='scheduled'
    and now() between s.starts_at and s.ends_at
    and (s.lifecycle_state is null or now()<s.ends_at)
    and questions.items is not null
    and (response.latest is null or s.repeat_days > 0
      and now()-response.latest >= make_interval(days=>s.repeat_days))
    and not exists (
      select from public.hommio_audience_rule r
      where (r.customer_id,r.owner_type,r.owner_id)=(c.customer_id,'survey',s.id)
        and not coalesce(
          r.kind='batch' and r.box_id=c.box_id or
          r.kind='dimension' and r.operator='eq' and exists (
            select from public.hommio_dimension_value d
            join public.hommio_dimension_def f on f.key=d.dimension_key
            where d.customer_id=c.customer_id and d.sn=c.sn and d.dimension_key=r.dimension_key
              and lower(d.value)=lower(r.value) and c.channel=any(f.channels)
              and f.filterable and f.requires='always'
          ),false)
    )
    and not exists (
      select from public.hommio_content_block b join public.hommio_campaign k
        on (k.id,k.customer_id,k.channel)=(b.owner_id,c.customer_id,c.channel)
      where b.customer_id=c.customer_id and b.owner_type='campaign'
        and b.block_type='survey_coupon_reward' and b.payload->>'surveyId'=s.id::text
        and k.status='published' and now() between k.starts_at and k.ends_at
    )
$$;
