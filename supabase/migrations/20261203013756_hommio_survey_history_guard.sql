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

  insert into public.hommio_audience_rule (customer_id, owner_type, owner_id, kind, box_id, dimension_key, operator, value)
    select p_customer_id, 'survey', saved_id, rule->>'kind', (rule->>'boxId')::uuid,
      rule->>'dimensionKey', 'eq', rule->>'value' from jsonb_array_elements(p_audience) rule;

  with stored as (
    insert into public.hommio_survey_question (survey_id, prompt, required, position, options)
      select saved_id, question->>'prompt', (question->>'required')::boolean, pos - 1,
        array(select jsonb_array_elements_text(question->'options'))
      from jsonb_array_elements(p_questions) with ordinality items(question, pos)
      returning id, prompt, required, position, options
  )
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'prompt', prompt, 'required', required,
    'options', options) order by position), '[]'::jsonb)
    into saved_questions from stored;
  return jsonb_build_object('id', saved_id, 'questions', saved_questions);
end;
$$;

revoke all on function public.hommio_save_survey(bigint, uuid, text, text, timestamptz, timestamptz, integer, integer, integer, jsonb, jsonb)
  from public, anon, authenticated;
grant execute on function public.hommio_save_survey(bigint, uuid, text, text, timestamptz, timestamptz, integer, integer, integer, jsonb, jsonb)
  to service_role;
