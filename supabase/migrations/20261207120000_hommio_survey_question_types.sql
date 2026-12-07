alter table public.hommio_survey_question
  add column question_type text not null default 'single_choice',
  add column rating_scale integer,
  add constraint hommio_survey_question_type_check
    check (question_type in ('single_choice','multiple_choice','text_input','rating')),
  add constraint hommio_survey_question_rating_scale_check
    check (case when question_type='rating' then rating_scale is not null and rating_scale in (3,4,5,7,10)
      else rating_scale is null end),
  add constraint hommio_survey_question_target_type_check
    check (question_type='single_choice' or audience_key is null);

alter table public.hommio_survey_response
  alter column answer drop not null,
  add column selected_options text[],
  add constraint hommio_survey_response_answer_check check (
    (answer is not null and selected_options is null)
    or (answer is null and selected_options is not null and cardinality(selected_options)>0
      and array_position(selected_options,null) is null)
  );

create function public.hommio_valid_survey_question(item jsonb)
returns boolean language plpgsql immutable set search_path='' as $$
declare
  mode text := coalesce(item->>'questionType','single_choice');
  choices jsonb := item->'options';
begin
  if jsonb_typeof(item->'prompt') is distinct from 'string' or nullif(btrim(item->>'prompt'),'') is null
    or jsonb_typeof(item->'required') is distinct from 'boolean'
    or jsonb_typeof(choices) is distinct from 'array'
    or mode not in ('single_choice','multiple_choice','text_input','rating')
    or (mode<>'single_choice' and nullif(item->>'audienceKey','') is not null)
  then return false; end if;
  if mode='rating' then
    return jsonb_array_length(choices)=0 and coalesce(item->'ratingScale' in ('3','4','5','7','10'),false);
  end if;
  if coalesce(jsonb_typeof(item->'ratingScale'),'null')<>'null' then return false; end if;
  if mode='text_input' then return jsonb_array_length(choices)=0; end if;
  return jsonb_array_length(choices)>=2
    and not exists (select from jsonb_array_elements(choices) a where jsonb_typeof(a)<>'string')
    and not exists (select from jsonb_array_elements_text(choices) a group by btrim(a)
      having count(*)>1 or nullif(btrim(a),'') is null);
end
$$;

create function public.hommio_survey_answer_value(question public.hommio_survey_question, item jsonb)
returns jsonb language plpgsql immutable set search_path='' as $$
declare
  selected jsonb := item->'options';
  written text;
  score numeric;
begin
  if jsonb_typeof(item) is distinct from 'object'
    or (select count(*) from unnest(array['option','options','text','rating']) k where item ? k)<>1
  then return null; end if;
  case question.question_type
    when 'single_choice' then
      if jsonb_typeof(item->'option')='string' and item->>'option'=any(question.options) then
        return jsonb_build_object('answer',item->>'option');
      end if;
    when 'multiple_choice' then
      if jsonb_typeof(selected)='array' then
        if jsonb_array_length(selected)>0
          and not exists (select from jsonb_array_elements(selected) a where jsonb_typeof(a)<>'string')
          and not exists (select from jsonb_array_elements_text(selected) a
            group by a having count(*)>1 or not a=any(question.options))
        then return jsonb_build_object('selectedOptions',selected); end if;
      end if;
    when 'text_input' then
      if jsonb_typeof(item->'text')='string' then
        written := regexp_replace(item->>'text','^[[:space:]]+|[[:space:]]+$','','g');
        if written<>'' then return jsonb_build_object('answer',written); end if;
      end if;
    when 'rating' then
      if jsonb_typeof(item->'rating')='number' then
        score := (item->>'rating')::numeric;
        if score=trunc(score) and score between 1 and question.rating_scale then
          return jsonb_build_object('answer',score::integer::text);
        end if;
      end if;
  end case;
  return null;
end
$$;

create function public.hommio_survey_answer_rows(survey uuid, entries jsonb)
returns table(question_id uuid,answer text,selected_options text[])
language sql stable set search_path='' as $$
  select q.id, parsed.value->>'answer',
    case when parsed.value ? 'selectedOptions' then array(select jsonb_array_elements_text(parsed.value->'selectedOptions')) end
  from jsonb_array_elements(entries) item
  join public.hommio_survey_question q on q.survey_id=survey and q.id::text=item->>'questionId'
  cross join lateral (select public.hommio_survey_answer_value(q,item) as value) parsed
  where parsed.value is not null
$$;

create function public.hommio_valid_survey_answers(survey uuid, entries jsonb)
returns boolean language plpgsql stable set search_path='' as $$
begin
  if jsonb_typeof(entries) is distinct from 'array' then return false; end if;
  return jsonb_array_length(entries)>0 and not exists (
    with parsed as (select question_id from public.hommio_survey_answer_rows(survey,entries))
    select 1 where (select count(*) from parsed)<>jsonb_array_length(entries)
      or exists (select from parsed group by question_id having count(*)>1)
      or exists (select from public.hommio_survey_question q where q.survey_id=survey and q.required
        and not exists(select from parsed where question_id=q.id))
  );
end
$$;

revoke all on function public.hommio_valid_survey_question(jsonb),public.hommio_survey_answer_value(public.hommio_survey_question,jsonb),
  public.hommio_survey_answer_rows(uuid,jsonb),public.hommio_valid_survey_answers(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.hommio_valid_survey_question(jsonb),public.hommio_survey_answer_value(public.hommio_survey_question,jsonb),
  public.hommio_survey_answer_rows(uuid,jsonb),public.hommio_valid_survey_answers(uuid,jsonb) to service_role;


-- Save and copy the typed configuration in the existing revision/eligibility transaction.

create or replace function public.hommio_save_survey(
  p_customer_id bigint, p_id uuid, p_channel text, p_title text,
  p_starts_at timestamptz, p_ends_at timestamptz, p_points integer,
  p_max_points integer, p_repeat_days integer, p_audience jsonb, p_questions jsonb
) returns jsonb
language plpgsql set search_path = '' as $$
declare
  saved_id uuid := p_id;
  saved_questions jsonb;
  has_history boolean;
begin
  if jsonb_typeof(p_questions) is distinct from 'array' then
    raise exception 'Check the survey questions.' using errcode='22023';
  end if;
  if jsonb_array_length(p_questions)=0 or exists (
    select from jsonb_array_elements(p_questions) q where not public.hommio_valid_survey_question(q)
  ) then raise exception 'Check the survey question types, answer options, and rating scales.' using errcode='22023'; end if;

  if p_id is null then
    insert into public.hommio_survey (customer_id, channel, title, starts_at, ends_at, points, max_points, repeat_days)
    values (p_customer_id, p_channel, p_title, p_starts_at, p_ends_at, p_points, p_max_points, p_repeat_days)
    returning id into saved_id;
  else
    -- Campaign submissions hold the shared form of this lock before validating questions.
    perform pg_advisory_xact_lock(hashtextextended('hommio_campaign:' || p_customer_id::text, 0));
    -- A response's parent foreign key also takes a conflicting row lock.
    perform 1 from public.hommio_survey s
      where s.id = p_id and s.customer_id = p_customer_id and s.channel = p_channel
      for update;
    if not found then raise exception 'Survey is not on this channel'; end if;

    select exists (select 1 from public.hommio_survey_response r where r.survey_id = p_id)
      into has_history;
    -- Older databases may receive this guard before the Campaign survey migration.
    if not has_history and to_regclass('public.hommio_campaign_survey_completion') is not null then
      select exists (
        select 1 from public.hommio_campaign_survey_completion c
        where c.customer_id = p_customer_id and c.channel = p_channel and c.survey_id = p_id
      ) into has_history;
    end if;
    if has_history then
      raise exception 'This survey has responses. Create a new survey to make changes.' using errcode = '55000';
    end if;

    update public.hommio_survey
      set title = p_title, starts_at = p_starts_at, ends_at = p_ends_at,
        points = p_points, max_points = p_max_points, repeat_days = p_repeat_days
      where id = saved_id;
    delete from public.hommio_audience_rule
      where customer_id = p_customer_id and owner_type = 'survey' and owner_id = saved_id;
    delete from public.hommio_survey_question where survey_id = saved_id;
  end if;

  insert into public.hommio_audience_rule (customer_id, owner_type, owner_id, kind, box_id, dimension_key, operator, value, sn_filter)
    select p_customer_id, 'survey', saved_id, rule->>'kind', (rule->>'boxId')::uuid,
      rule->>'dimensionKey', 'eq', rule->>'value',rule->'snFilter' from jsonb_array_elements(p_audience) rule;

  if exists(select from jsonb_array_elements(p_questions) q
      where nullif(q->>'audienceKey','') is not null and not exists(
        select from public.hommio_sn_dimension d where d.key=q->>'audienceKey'
        and exists(select from jsonb_array_elements_text(q->'options') a where a=any(d.choices)
          and (d.key<>'subscription_interest' or a='Interested')))) then
    raise exception 'Include a standard answer for the selected audience dimension.' using errcode='22023';
  end if;
  with stored as (
    insert into public.hommio_survey_question (survey_id, prompt, required, position, options, audience_key, question_type, rating_scale)
      select saved_id, question->>'prompt', (question->>'required')::boolean, pos - 1,
        array(select jsonb_array_elements_text(question->'options')),nullif(question->>'audienceKey',''),
        coalesce(question->>'questionType','single_choice'),(question->>'ratingScale')::integer
      from jsonb_array_elements(p_questions) with ordinality items(question, pos)
      returning id, prompt, required, position, options, question_type, rating_scale
  )
  select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', id, 'prompt', prompt, 'required', required,
    'options', options, 'questionType', nullif(question_type,'single_choice'), 'ratingScale',rating_scale)) order by position), '[]'::jsonb)
    into saved_questions from stored;
  return jsonb_build_object('id', saved_id, 'questions', saved_questions);
end;
$$;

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
    select coalesce(jsonb_agg(jsonb_build_object('prompt',prompt,'required',required,'options',options,'questionType',question_type,'ratingScale',rating_scale) order by position,id),'[]'::jsonb)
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
      or exists (select from public.hommio_survey_question q where survey_id=new_id and not public.hommio_valid_survey_question(
        jsonb_build_object('prompt',q.prompt,'required',q.required,'options',q.options,'questionType',q.question_type,'ratingScale',q.rating_scale)))
    then raise exception 'Check the questions and answer options before publishing.' using errcode='22023'; end if;
  end if;
  return jsonb_build_object('id',chosen.id,'revision',chosen.revision);
end;
$$;

-- Reject typed writes on deployments that have not applied this migration.
create function public.hommio_change_typed_survey(p_customer bigint,p_channel text,p_action text,p_id uuid,p_revision integer,p_data jsonb)
returns jsonb language sql set search_path='' as $$
  select public.hommio_change_survey(p_customer,p_channel,p_action,p_id,p_revision,p_data)
$$;
revoke all on function public.hommio_change_typed_survey(bigint,text,text,uuid,integer,jsonb) from public,anon,authenticated;
grant execute on function public.hommio_change_typed_survey(bigint,text,text,uuid,integer,jsonb) to service_role;

-- Preserve existing card eligibility, reward, locking, and idempotency behavior.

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
    select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id',q.id,'prompt',q.prompt,'required',q.required,'options',q.options,
      'questionType',nullif(q.question_type,'single_choice'),'ratingScale',q.rating_scale))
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
    and public.hommio_sn_survey_rules(c.customer_id,c.channel,c.sn,c.box_id,s.id,null)
    and not exists (
      select from public.hommio_content_block b join public.hommio_campaign k
        on (k.id,k.customer_id,k.channel)=(b.owner_id,c.customer_id,c.channel)
      where b.customer_id=c.customer_id and b.owner_type='campaign'
        and b.block_type='survey_coupon_reward' and b.payload->>'surveyId'=s.id::text
        and k.status='published' and now() between k.starts_at and k.ends_at
    )
$$;

create or replace function public.hommio_toki_earn_surveys(p_sn text,p_id uuid,p_hash text,p_tier text)
returns jsonb language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', s.id, 'title', s.title, 'questions', questions.items,
    'requiresLogin',coalesce(s.points,0)>0 and who.shopper is null,
    'points',greatest(0,coalesce(s.points,0))
  ) order by s.ends_at,s.id), '[]'::jsonb)
  from public.hommio_card_program_context(p_sn) c
  cross join lateral (select public.hommio_toki_identity(c.customer_id,p_sn,p_hash)->>'shopper' as shopper) who
  join public.hommio_survey s on (s.customer_id,s.channel)=(c.customer_id,c.channel)
  cross join lateral (
    select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id',q.id,'prompt',q.prompt,'required',q.required,'options',q.options,
      'questionType',nullif(q.question_type,'single_choice'),'ratingScale',q.rating_scale))
      order by q.position,q.id) as items
    from public.hommio_survey_question q where q.survey_id=s.id
  ) questions
  cross join lateral (
    select max(r.created_at) as latest from public.hommio_survey_response r where r.survey_id=s.id and r.sn=c.sn
  ) response
  where c.toki and c.channel='dtc' and (p_id is null or s.id=p_id) and coalesce(s.lifecycle_state,'scheduled')='scheduled'
    and now() between s.starts_at and s.ends_at
    and (s.lifecycle_state is null or now()<s.ends_at)
    and questions.items is not null
    and (response.latest is null or s.repeat_days > 0
      and now()-response.latest >= make_interval(days=>s.repeat_days))
    and public.hommio_sn_survey_rules(c.customer_id,c.channel,c.sn,c.box_id,s.id,case when who.shopper is not null then p_tier end)
    and not exists (
      select from public.hommio_content_block b join public.hommio_campaign k
        on (k.id,k.customer_id,k.channel)=(b.owner_id,c.customer_id,c.channel)
      where b.customer_id=c.customer_id and b.owner_type='campaign'
        and b.block_type='survey_coupon_reward' and b.payload->>'surveyId'=s.id::text
        and k.status='published' and now() between k.starts_at and k.ends_at
    )
$$;

create or replace function public.hommio_submit_earn_survey(
  p_sn text, p_id uuid, p_operation uuid, p_answers jsonb
) returns jsonb language plpgsql set search_path = '' as $$
declare
  card record;
  survey jsonb;
  submission uuid;
  points_to_grant integer;
begin
  select * into card from public.hommio_card_context(p_sn) where channel='dtc';
  if not found then return jsonb_build_object('state','unavailable'); end if;

  perform pg_advisory_xact_lock_shared(hashtextextended('hommio_campaign:' || card.customer_id::text,0));
  perform pg_advisory_xact_lock(hashtextextended(concat_ws(':','hommio_survey',card.customer_id,p_sn,p_id),0));
  perform 1 from public.hommio_survey s
    where (s.id,s.customer_id,s.channel)=(p_id,card.customer_id,card.channel) for key share;
  if not found then return jsonb_build_object('state','unavailable'); end if;

  select (properties->>'points_awarded')::integer into points_to_grant
  from public.hommio_event e where (e.customer_id,e.sn,e.channel,e.name)=(card.customer_id,p_sn,card.channel,'complete_survey')
    and e.properties->>'operation_id'=p_operation::text and e.properties->>'survey_id'=p_id::text
    and jsonb_typeof(e.properties->'points_awarded')='number';
  if found then return jsonb_build_object('state','completed','points',points_to_grant); end if;

  survey := public.hommio_earn_surveys(p_sn,p_id)->0;
  if survey is null then return jsonb_build_object('state','unavailable'); end if;
  if p_operation is null or not public.hommio_valid_survey_answers(p_id,p_answers) then
    return jsonb_build_object('state','invalid');
  end if;

  points_to_grant := (survey->>'points')::integer;
  submission := gen_random_uuid();
  insert into public.hommio_survey_response(survey_id,question_id,sn,answer,selected_options,submission_id)
    select p_id,a.question_id,p_sn,a.answer,a.selected_options,submission
    from public.hommio_survey_answer_rows(p_id,p_answers) a;
  if points_to_grant>0 then
    insert into public.hommio_point_ledger(customer_id,sn,action_key,points)
      values(card.customer_id,p_sn,'complete_survey',points_to_grant);
  end if;
  insert into public.hommio_event(customer_id,sn,channel,name,occurred_at,properties)
    values(card.customer_id,p_sn,card.channel,'complete_survey',now(),
      jsonb_build_object('survey_id',p_id,'submission_id',submission,'operation_id',p_operation,'points_awarded',points_to_grant));
  return jsonb_build_object('state','completed','points',points_to_grant);
end
$$;

create or replace function public.hommio_submit_toki_survey(
  p_sn text, p_id uuid, p_operation uuid, p_answers jsonb,p_hash text,p_shopper text,p_tier text
) returns jsonb language plpgsql set search_path = '' as $$
declare
  card record;
  survey jsonb;
  submission uuid;
  session_shopper text; paid boolean; legacy_cap integer;
  points_to_grant integer;
begin
  select * into card from public.hommio_card_program_context(p_sn) where toki;
  if not found then return jsonb_build_object('state','unavailable'); end if;

  perform pg_advisory_xact_lock_shared(hashtextextended('hommio_campaign:' || card.customer_id::text,0));
  select coalesce(s.points,0)>0,s.max_points into paid,legacy_cap from public.hommio_survey s
    where (s.id,s.customer_id,s.channel)=(p_id,card.customer_id,card.channel) for key share;
  if not found then return jsonb_build_object('state','unavailable'); end if;
  session_shopper:=public.hommio_toki_identity(card.customer_id,p_sn,p_hash)->>'shopper';
  if paid and (session_shopper is null or p_shopper is distinct from session_shopper) then
    return jsonb_build_object('state','membership_required');
  end if;
  perform pg_advisory_xact_lock(hashtextextended(concat_ws(':','hommio_survey',card.customer_id,p_sn,p_id),0));
  if exists(select from public.hommio_event e where e.customer_id=card.customer_id and e.name='complete_survey'
    and e.properties->>'operation_id'=p_operation::text and e.properties->>'survey_id'=p_id::text
    and e.sn=p_sn and (not paid or e.properties->>'toki_shopper'=session_shopper)) then
    return jsonb_build_object('state','completed','points',0);
  end if;

  survey:=public.hommio_toki_earn_surveys(p_sn,p_id,p_hash,p_tier)->0;
  if survey is null then return jsonb_build_object('state','unavailable'); end if;
  if p_operation is null or not public.hommio_valid_survey_answers(p_id,p_answers) then
    return jsonb_build_object('state','invalid');
  end if;

  points_to_grant := (survey->>'points')::integer;
  -- Older deployed services still post manual credits. Keep their historical cap while native activity submissions roll out.
  if paid and legacy_cap is not null and current_setting('hommio.toki_activity_delivery',true) is distinct from 'native' then
    perform pg_advisory_xact_lock(hashtextextended(concat_ws(':','hommio_toki_survey',card.customer_id,p_id,session_shopper),0));
    select least(points_to_grant,greatest(0,legacy_cap-coalesce(sum((e.properties->>'points_requested')::integer),0)))
    into points_to_grant from public.hommio_event e
    where (e.customer_id,e.channel,e.name)=(card.customer_id,card.channel,'complete_survey')
      and e.properties->>'survey_id'=p_id::text and e.properties->>'toki_shopper'=session_shopper
      and jsonb_typeof(e.properties->'points_requested')='number';
  end if;
  submission := gen_random_uuid();
  insert into public.hommio_survey_response(survey_id,question_id,sn,answer,selected_options,submission_id,toki_shopper)
    select p_id,a.question_id,p_sn,a.answer,a.selected_options,submission,session_shopper
    from public.hommio_survey_answer_rows(p_id,p_answers) a;
  insert into public.hommio_event(customer_id,sn,channel,name,occurred_at,properties)
    values(card.customer_id,p_sn,card.channel,'complete_survey',now(),
      jsonb_build_object('survey_id',p_id,'submission_id',submission,'operation_id',p_operation,'points_requested',points_to_grant,'toki_shopper',session_shopper));
  return jsonb_build_object('state','completed','points',0,'requested',points_to_grant);
end
$$;

create or replace function public.hommio_submit_campaign_survey(
  p_customer_id bigint, p_channel text, p_sn text, p_survey_id uuid, p_campaign_id uuid,
  p_coupon_id uuid, p_fc_user_id text, p_magnet_id bigint, p_answers jsonb
) returns jsonb
language plpgsql set search_path = public, pg_temp as $$
declare
  completion hommio_campaign_survey_completion%rowtype;
  shopper fc_user_identity%rowtype;
  issuer fc_coupon_campaign%rowtype;
  coupon_code fc_coupon_code%rowtype;
  selected_assignment uuid;
  result jsonb;
  coupon_title text;
begin
  select * into shopper from fc_user_identity
    where fc_user_id = p_fc_user_id and magnet_id = p_magnet_id and customer_id = p_customer_id
      and shopify_customer_id is not null for update;
  if not found then raise exception 'Sign in on this card to complete the survey'; end if;
  perform pg_advisory_xact_lock_shared(hashtextextended('hommio_campaign:' || p_customer_id::text, 0));
  perform pg_advisory_xact_lock(hashtextextended(concat_ws(':', 'hommio_survey', p_customer_id, p_sn, p_survey_id), 0));

  select * into completion from hommio_campaign_survey_completion s
    where s.customer_id = p_customer_id and s.channel = p_channel and s.sn = p_sn and s.survey_id = p_survey_id;
  if found and completion.fc_user_id <> p_fc_user_id then return jsonb_build_object('state', 'completed'); end if;
  if completion.submission_id is null then
    if exists(select 1 from hommio_survey_response r where r.sn = p_sn and r.survey_id = p_survey_id) then
      return jsonb_build_object('state', 'completed');
    end if;
    if p_answers is null or not exists (
      select 1 from hommio_campaign c
        join hommio_content_block b on b.owner_id = c.id and b.customer_id = c.customer_id
        join hommio_survey s on s.id = p_survey_id and s.customer_id = c.customer_id and s.channel = c.channel
      where c.id = p_campaign_id and c.customer_id = p_customer_id and c.channel = p_channel
        and c.status = 'published' and now() between c.starts_at and c.ends_at
        and now() between s.starts_at and s.ends_at
        and coalesce(s.lifecycle_state,'scheduled')='scheduled'
        and exists(select from public.hommio_card_context(p_sn) card where (card.customer_id,card.channel)=(p_customer_id,p_channel)
          and public.hommio_sn_survey_rules(card.customer_id,card.channel,p_sn,card.box_id,s.id,null))
        and (public.hommio_home(p_sn)->'campaignIds') ? c.id::text
        and b.owner_type = 'campaign' and b.block_type = 'survey_coupon_reward'
        and b.payload->>'surveyId' = p_survey_id::text and b.payload->>'couponId' = p_coupon_id::text
    ) then raise exception 'This card is outside the survey reward window'; end if;

    if not public.hommio_valid_survey_answers(p_survey_id,p_answers) then
      raise exception 'Survey answers are invalid';
    end if;

    insert into hommio_campaign_survey_completion (customer_id, channel, sn, survey_id, campaign_id, coupon_id, fc_user_id)
      values (p_customer_id, p_channel, p_sn, p_survey_id, p_campaign_id, p_coupon_id, p_fc_user_id) returning * into completion;
    insert into hommio_survey_response (survey_id,question_id,sn,answer,selected_options,created_at,submission_id)
      select p_survey_id,a.question_id,p_sn,a.answer,a.selected_options,completion.submitted_at,completion.submission_id
      from public.hommio_survey_answer_rows(p_survey_id,p_answers) a;
    insert into hommio_event (customer_id, channel, sn, name, occurred_at, properties)
      values (p_customer_id, p_channel, p_sn, 'complete_survey', completion.submitted_at,
        jsonb_build_object('survey_id', p_survey_id, 'submission_id', completion.submission_id));
  end if;

  select title into coupon_title from hommio_coupon where id = completion.coupon_id and customer_id = p_customer_id;
  if completion.issue_state <> 'issued' then
    begin
      select f.* into issuer from hommio_coupon c join fc_coupon_campaign f on f.customer_id = c.customer_id
        and (f.campaign_id = c.campaign_id or (c.campaign_id is null and f.shopify_discount_node_id = c.external_id))
      where c.id = completion.coupon_id and c.customer_id = p_customer_id and c.channel = p_channel
        and c.source = 'shopify' and c.enabled is true and coalesce(c.claim_limit, 1) > 0
        and now() >= coalesce(c.starts_at, '-infinity') and now() <= coalesce(c.ends_at, 'infinity')
        and f.status = 'active' and f.shopify_discount_node_id is not null
        and now() >= coalesce(f.starts_at, '-infinity') and now() <= coalesce(f.ends_at, 'infinity')
      order by f.campaign_id limit 1;
      if not found then raise exception 'Coupon source is unavailable'; end if;

      select a.assignment_id into selected_assignment from fc_coupon_assignment a join fc_coupon_code cc on cc.coupon_code_id = a.coupon_code_id
        where a.customer_id = p_customer_id and a.campaign_id = issuer.campaign_id
          and a.magnet_id = p_magnet_id and a.fc_user_id = p_fc_user_id
          and now() <= coalesce(cc.expires_at, 'infinity') and cc.status <> 'redeemed' order by a.assigned_at desc limit 1;
      if selected_assignment is null then
        select * into coupon_code from fc_coupon_code cc
          where cc.customer_id = p_customer_id and cc.campaign_id = issuer.campaign_id
            and (issuer.distribution_mode = 'shared_code' and cc.usage_mode = 'shared' and cc.status in ('available', 'assigned')
              or issuer.distribution_mode <> 'shared_code' and cc.usage_mode = 'unique' and cc.status = 'available')
            and now() <= coalesce(cc.expires_at, 'infinity')
          order by cc.created_at, cc.coupon_code_id limit 1 for update skip locked;
        if not found then raise exception 'No available coupon codes'; end if;
        if not fc_campaign_is_allocatable(p_customer_id, issuer.campaign_id, p_magnet_id) then raise exception 'Coupon limit reached'; end if;
        if issuer.distribution_mode = 'shared_code' then
          result := fc_finalize_shared_coupon_assignment(coupon_code.coupon_code_id, p_customer_id, issuer.campaign_id,
            p_fc_user_id, p_magnet_id, shopper.email, shopper.klaviyo_profile_id, shopper.shopify_customer_id, p_channel,
            'task_completed', coalesce(coupon_code.shopify_discount_node_id, issuer.shopify_discount_node_id),
            coupon_code.shopify_redeem_code_id, coalesce(coupon_code.expires_at, issuer.ends_at));
        else
          result := fc_finalize_coupon_assignment(coupon_code.coupon_code_id, p_customer_id, issuer.campaign_id,
            p_fc_user_id, p_magnet_id, shopper.email, shopper.klaviyo_profile_id, shopper.shopify_customer_id, p_channel,
            'task_completed', coalesce(coupon_code.shopify_discount_node_id, issuer.shopify_discount_node_id),
            coupon_code.shopify_redeem_code_id, coalesce(coupon_code.expires_at, issuer.ends_at));
        end if;
        selected_assignment := (result->'assignment'->>'assignment_id')::uuid;
      end if;
      if selected_assignment is null then raise exception 'Coupon was not assigned'; end if;
      update hommio_campaign_survey_completion set assignment_id = selected_assignment, issue_state = 'issued'
        where submission_id = completion.submission_id returning * into completion;
    exception when others then
      update hommio_campaign_survey_completion set issue_state = 'failed'
        where submission_id = completion.submission_id returning * into completion;
    end;
  end if;
  return jsonb_build_object('state', completion.issue_state, 'submissionId', completion.submission_id, 'couponTitle', coupon_title);
end;
$$;
