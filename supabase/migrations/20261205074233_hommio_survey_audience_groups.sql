-- Surveys and Banner use the same named groups and registered-card ranges.
alter table public.hommio_survey add column sn_groups jsonb check (sn_groups is null or jsonb_typeof(sn_groups)='array');

create or replace function public.hommio_sn_matches(p_facts jsonb,p_rule jsonb) returns boolean
language sql immutable set search_path='' as $$
 select coalesce(jsonb_typeof(actual)='array' and (jsonb_array_length(actual)>0 or p_rule->>'filter'='klaviyo_segment')
   and cardinality(wanted)>0 and case p_rule->>'operator'
     when 'is' then actual ?| wanted when 'any' then actual ?| wanted when 'contains' then actual ?| wanted
     when 'is_not' then not actual ?| wanted when 'none' then not actual ?| wanted when 'not_contains' then not actual ?| wanted
     when 'all' then actual ?& wanted else false end,false)
 from (select p_facts->(p_rule->>'filter') actual,array(select jsonb_array_elements_text(p_rule->'values')) wanted) s
$$;

alter function public.hommio_sn_survey_rules(bigint,text,text,uuid,uuid,text) rename to hommio_legacy_survey_rules;
create function public.hommio_sn_survey_rules(p_customer bigint,p_channel text,p_sn text,p_box uuid,p_id uuid,p_tier text)
returns boolean language sql stable set search_path='' as $$
 select coalesce((select (s.sn_groups is null or exists (
   select from public.hommio_sn_registered c cross join lateral jsonb_array_elements(s.sn_groups) g
   where (c.customer_id,c.channel,c.sn,c.box_id)=(p_customer,p_channel,p_sn,p_box) and public.hommio_sn_group_match(public.hommio_sn_facts(p_customer,p_channel,p_sn),g,p_box)))
   and public.hommio_legacy_survey_rules(p_customer,p_channel,p_sn,p_box,p_id,p_tier)
   from public.hommio_survey s where (s.customer_id,s.channel,s.id)=(p_customer,p_channel,p_id)),false)
$$;
revoke all on function public.hommio_sn_survey_rules(bigint,text,text,uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.hommio_sn_survey_rules(bigint,text,text,uuid,uuid,text) to service_role;

create or replace function public.hommio_change_survey(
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
      sn_groups=existing.sn_groups,creation_key=operation,updated_at=checked_at where id=new_id returning * into chosen;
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
      internal_notes=nullif(btrim(p_data->>'notes'),''),
      sn_groups=case when p_data ? 'audienceGroups' then p_data->'audienceGroups' else existing.sn_groups end,creation_key=coalesce(creation_key,operation)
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

  if chosen.sn_groups is not null and (p_action='save' or desired='scheduled') then
    perform public.hommio_sn_validate_groups(chosen.sn_groups);
    perform public.hommio_sn_validate_scope(p_customer,p_channel,chosen.sn_groups,false);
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
          or r.kind='dimension' and r.dimension_key='membership_tier' and public.hommio_toki_program(p_customer,p_channel)
            and exists(select from public.hommio_toki_tier t where t.customer_id=p_customer and t.name=r.value)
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
    if chosen.sn_groups is null and not exists (select from public.hommio_audience_rule where (customer_id,owner_type,owner_id)=(p_customer,'survey',new_id)) then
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

-- A distinct entry point prevents older deployments from acknowledging JSON they do not persist.
create function public.hommio_change_grouped_survey(p_customer bigint,p_channel text,p_action text,p_id uuid,p_revision integer,p_data jsonb)
returns jsonb language sql set search_path='' as $$
 select public.hommio_change_survey(p_customer,p_channel,p_action,p_id,p_revision,p_data)
$$;
revoke all on function public.hommio_change_grouped_survey(bigint,text,text,uuid,integer,jsonb) from public,anon,authenticated;
grant execute on function public.hommio_change_grouped_survey(bigint,text,text,uuid,integer,jsonb) to service_role;
