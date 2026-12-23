-- Existing responses are immutable. A NULL revision predates the first wording snapshot.
alter table public.hommio_survey add column wording_history jsonb not null default '[]';
alter table public.hommio_survey_response add column survey_revision integer;

create function public.hommio_stamp_survey_response() returns trigger language plpgsql set search_path='' as $$
begin
  select revision into strict new.survey_revision from public.hommio_survey where id=new.survey_id for share;
  return new;
end $$;
revoke all on function public.hommio_stamp_survey_response() from public,anon,authenticated;
create trigger hommio_stamp_survey_response before insert on public.hommio_survey_response
  for each row execute function public.hommio_stamp_survey_response();

-- Use the original validated writer for Active forms without submissions. Its history
-- guard runs under the same lock as submission and rejects a racing first answer.
do $patch$
declare
  definition text:=pg_get_functiondef('public.hommio_change_survey(bigint,text,text,uuid,integer,jsonb)'::regprocedure);
begin
  if strpos(definition,$q$phase not in ('draft','unscheduled','paused','upcoming')$q$)=0
    or strpos(definition,$q$when 'upcoming' then 'scheduled'$q$)=0 then
    raise exception 'Unexpected survey lifecycle. Check the installed survey migrations.';
  end if;
  definition:=replace(definition,$q$phase not in ('draft','unscheduled','paused','upcoming')$q$,
    $q$phase not in ('draft','unscheduled','paused','upcoming','active')$q$);
  definition:=replace(definition,$q$when 'upcoming' then 'scheduled'$q$,
    $q$when 'upcoming' then 'scheduled' when 'active' then 'scheduled'$q$);
  definition:=replace(definition,'if chosen.starts_at is null or',
    $q$if (phase='active' and chosen.starts_at>checked_at) or chosen.starts_at is null or$q$);
  execute definition;
end $patch$;

create function public.hommio_manage_survey(p_customer bigint,p_channel text,p_action text,p_id uuid,p_revision integer,p_data jsonb)
returns jsonb language plpgsql set search_path='' as $$
declare
  s public.hommio_survey;
  q public.hommio_survey_question;
  item jsonb;
  snapshot jsonb:='[]';
  phase text;
  checked timestamptz;
  finish timestamptz;
  groups jsonb;
  has_answers boolean;
  title_text text;
begin
  perform pg_advisory_xact_lock(hashtextextended('hommio_campaign:'||p_customer::text,0));
  select * into s from public.hommio_survey
    where (id,customer_id,channel)=(p_id,p_customer,p_channel) for update;
  if not found then raise exception 'Survey not found.' using errcode='P0002'; end if;
  if s.revision is distinct from p_revision then
    raise exception 'This survey changed. Refresh before trying again.' using errcode='55000';
  end if;
  checked:=clock_timestamp();
  phase:=case when s.lifecycle_state='draft' then 'draft' when s.ends_at<=checked then 'ended'
    when s.lifecycle_state='paused' then 'paused' when s.starts_at is null then 'unscheduled'
    when s.starts_at>checked then 'upcoming' else 'active' end;
  if p_action='end' then
    if phase not in ('paused','active') then raise exception 'Only active or paused surveys can end.' using errcode='55000'; end if;
    -- Closed to new submissions immediately, even for consumers using an old form.
    -- A past end time takes precedence over paused in every lifecycle transition.
    update public.hommio_survey set ends_at=checked,lifecycle_state='paused' where id=p_id returning * into s;
    return jsonb_build_object('id',s.id,'revision',s.revision);
  end if;

  has_answers:=exists(select from public.hommio_survey_response where survey_id=p_id)
    or exists(select from public.hommio_campaign_survey_completion where survey_id=p_id);
  if p_action='delete' then
    if phase not in ('draft','upcoming','paused','ended') or has_answers or
      exists(select from public.hommio_content_block where customer_id=p_customer and payload->>'surveyId'=p_id::text) or
      exists(select from public.hommio_campaign where customer_id=p_customer and (
        draft_payload#>>'{surveyReward,surveyId}'=p_id::text or
        draft_payload->'blocks' @> jsonb_build_array(jsonb_build_object('payload',jsonb_build_object('surveyId',p_id::text))))) or
      exists(select from public.hommio_toki_activity_rule where customer_id=p_customer and rule_key='survey:'||p_id::text) or
      exists(select from public.hommio_event where customer_id=p_customer and channel=p_channel
        and name='complete_survey' and properties->>'survey_id'=p_id::text)
    then raise exception 'Active, answered or referenced surveys cannot be deleted.' using errcode='55000'; end if;
    delete from public.hommio_audience_rule where customer_id=p_customer and owner_type='survey' and owner_id=p_id;
    delete from public.hommio_survey where id=p_id;
    return jsonb_build_object('id',p_id);
  end if;
  if p_action is distinct from 'revise' or phase not in ('active','paused') or not has_answers then
    raise exception 'This survey changed. Refresh before editing.' using errcode='55000';
  end if;

  if date_trunc('milliseconds',s.starts_at) is distinct from (p_data->>'startsAt')::timestamptz
    or s.points is distinct from (p_data->>'points')::int or s.max_points is distinct from (p_data->>'maxPoints')::int
    or s.reward_coupon_id is distinct from (p_data->>'rewardCouponId')::uuid
    or coalesce(s.repeat_days,0) is distinct from (p_data->>'repeatDays')::int then
    raise exception 'The start time, rewards and submission interval are locked.' using errcode='55000';
  end if;
  title_text:=btrim(p_data->>'title');
  finish:=nullif(p_data->>'endsAt','')::timestamptz;
  if nullif(title_text,'') is null or length(title_text)>300 or finish<=greatest(checked,s.starts_at)
    or jsonb_typeof(p_data->'audience') is distinct from 'array' then
    raise exception 'Check the name, end time and audience.' using errcode='22023';
  end if;
  if jsonb_typeof(p_data->'questions') is distinct from 'array' or jsonb_array_length(p_data->'questions')=0 then
    raise exception 'Question structure is locked.' using errcode='55000';
  end if;
  for q in select * from public.hommio_survey_question where survey_id=p_id order by position,id for update loop
    item:=p_data->'questions'->jsonb_array_length(snapshot);
    if item->>'id' is distinct from q.id::text or not public.hommio_valid_survey_question(item)
      or q.required is distinct from (item->>'required')::boolean
      or q.question_type<>coalesce(item->>'questionType','single_choice')
      or q.rating_scale is distinct from (item->>'ratingScale')::integer
      or q.audience_key is distinct from nullif(item->>'audienceKey','')
      or cardinality(q.options)<>jsonb_array_length(item->'options')
      or exists(select from jsonb_array_elements_text(item->'options') with ordinality a(label,pos)
        where label=any(q.options) and label<>q.options[pos])
    then raise exception 'Question structure, order and answer mapping are locked.' using errcode='55000'; end if;
    if q.audience_key is not null and item->'options' is distinct from to_jsonb(q.options) then
      raise exception 'Mapped answers are locked. Duplicate the survey to change them.' using errcode='55000';
    end if;
    snapshot:=snapshot||jsonb_build_array(jsonb_build_object('id',q.id,'prompt',q.prompt,'options',q.options));
    update public.hommio_survey_question set prompt=item->>'prompt',
      options=array(select jsonb_array_elements_text(item->'options')) where id=q.id;
  end loop;
  if jsonb_array_length(snapshot)<>jsonb_array_length(p_data->'questions') then
    raise exception 'Question structure is locked.' using errcode='55000';
  end if;
  groups:=coalesce(p_data->'audienceGroups',s.sn_groups);
  if groups is not null then
    perform public.hommio_sn_validate_groups(groups);
    perform public.hommio_sn_validate_scope(p_customer,p_channel,groups,false);
  elsif jsonb_array_length(p_data->'audience')=0 then
    raise exception 'Choose an audience.' using errcode='22023';
  end if;
  delete from public.hommio_audience_rule where (customer_id,owner_type,owner_id)=(p_customer,'survey',p_id);
  insert into public.hommio_audience_rule(customer_id,owner_type,owner_id,kind,box_id,dimension_key,operator,value,sn_filter)
    select p_customer,'survey',p_id,r->>'kind',(r->>'boxId')::uuid,r->>'dimensionKey','eq',r->>'value',r->'snFilter'
    from jsonb_array_elements(p_data->'audience') r;
  if exists(select from public.hommio_audience_rule r where (r.customer_id,r.owner_type,r.owner_id)=(p_customer,'survey',p_id)
    and not (r.kind='batch' and exists(select from public.hommio_box b join public.hommio_order_channel o using(customer_id,order_id)
      where (b.id,b.customer_id,o.channel)=(r.box_id,p_customer,p_channel))
      or r.kind='dimension' and r.dimension_key='membership_tier' and public.hommio_toki_program(p_customer,p_channel)
        and exists(select from public.hommio_toki_tier t where t.customer_id=p_customer and t.name=r.value)
      or r.kind='dimension' and nullif(btrim(r.value),'') is not null and exists(select from public.hommio_dimension_def d
        where d.key=r.dimension_key and d.filterable and d.grain='sn' and d.requires='always' and p_channel=any(d.channels))))
  then raise exception 'Choose a valid audience for this channel.' using errcode='22023'; end if;
  update public.hommio_survey set title=title_text,purpose=nullif(btrim(p_data->>'purpose'),''),
    internal_notes=nullif(btrim(p_data->>'notes'),''),ends_at=finish,sn_groups=groups,
    wording_history=s.wording_history||jsonb_build_array(jsonb_build_object('revision',s.revision,'title',s.title,'questions',snapshot))
    where id=p_id returning * into s;
  return jsonb_build_object('id',s.id,'revision',s.revision);
end $$;

-- One scoped snapshot includes every submission, even beyond the REST row limit.
create function public.hommio_survey_export(p_customer bigint,p_channel text,p_id uuid)
returns jsonb language sql stable set search_path='' as $$
  select jsonb_build_object('survey',jsonb_build_object('id',s.id,'title',s.title,'starts_at',s.starts_at,
    'ends_at',s.ends_at,'revision',s.revision,'wording_history',s.wording_history,
    'hommio_survey_question',(select jsonb_agg(jsonb_build_object('id',q.id,'prompt',q.prompt,'options',q.options,
      'question_type',q.question_type,'rating_scale',q.rating_scale) order by q.position,q.id)
      from public.hommio_survey_question q where q.survey_id=s.id)),
    'answers',coalesce((select jsonb_agg(jsonb_build_object('question_id',r.question_id,'sn',r.sn,'answer',r.answer,
      'selected_options',r.selected_options,'created_at',r.created_at,'submission_id',r.submission_id,
      'survey_revision',r.survey_revision) order by r.created_at,r.submission_id,r.question_id)
    from public.hommio_survey_response r where r.survey_id=s.id and r.sn not like 'sample-%'),'[]'))
  from public.hommio_survey s where (s.id,s.customer_id,s.channel)=(p_id,p_customer,p_channel)
$$;
revoke all on function public.hommio_manage_survey(bigint,text,text,uuid,integer,jsonb),
  public.hommio_survey_export(bigint,text,uuid) from public,anon,authenticated;
grant execute on function public.hommio_manage_survey(bigint,text,text,uuid,integer,jsonb),
  public.hommio_survey_export(bigint,text,uuid) to service_role;
