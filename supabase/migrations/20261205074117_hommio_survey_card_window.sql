-- All shoppers using one card share its submission window and the same lock as ordinary and campaign surveys.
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
    select jsonb_agg(jsonb_build_object('id',q.id,'prompt',q.prompt,'required',q.required,'options',q.options)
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
  if p_operation is null or jsonb_typeof(p_answers) is distinct from 'array' then
    return jsonb_build_object('state','invalid');
  end if;
  if jsonb_array_length(p_answers)=0 or exists (
    select from jsonb_array_elements(p_answers) a where not exists (
      select from public.hommio_survey_question q where q.survey_id=p_id
        and q.id::text=a->>'questionId' and a->>'option'=any(q.options)
    )
  ) or exists (
    select from public.hommio_survey_question q where q.survey_id=p_id and q.required
      and not exists (select from jsonb_array_elements(p_answers) a where a->>'questionId'=q.id::text)
  ) or exists (
    select from jsonb_array_elements(p_answers) a group by a->>'questionId' having count(*)>1
  ) then return jsonb_build_object('state','invalid'); end if;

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
  insert into public.hommio_survey_response(survey_id,question_id,sn,answer,submission_id,toki_shopper)
    select p_id,(a->>'questionId')::uuid,p_sn,a->>'option',submission,session_shopper from jsonb_array_elements(p_answers) a;
  insert into public.hommio_event(customer_id,sn,channel,name,occurred_at,properties)
    values(card.customer_id,p_sn,card.channel,'complete_survey',now(),
      jsonb_build_object('survey_id',p_id,'submission_id',submission,'operation_id',p_operation,'points_requested',points_to_grant,'toki_shopper',session_shopper));
  return jsonb_build_object('state','completed','points',0,'requested',points_to_grant);
end
$$;
