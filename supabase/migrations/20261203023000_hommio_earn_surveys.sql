-- Scope wallet surveys to the registered DTC card, with the same rules for read and submit.
create index if not exists hommio_survey_response_card_latest
  on public.hommio_survey_response (survey_id, sn, created_at desc);

create index if not exists hommio_earn_survey_events
  on public.hommio_event (customer_id, sn, (properties->>'survey_id')) where name='complete_survey';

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
  where c.channel='dtc' and (p_id is null or s.id=p_id) and now() between s.starts_at and s.ends_at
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
  submission := gen_random_uuid();
  insert into public.hommio_survey_response(survey_id,question_id,sn,answer,submission_id)
    select p_id,(a->>'questionId')::uuid,p_sn,a->>'option',submission from jsonb_array_elements(p_answers) a;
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

revoke all on function public.hommio_earn_surveys(text,uuid), public.hommio_submit_earn_survey(text,uuid,uuid,jsonb)
  from public, anon, authenticated;
grant execute on function public.hommio_earn_surveys(text,uuid), public.hommio_submit_earn_survey(text,uuid,uuid,jsonb)
  to service_role;
