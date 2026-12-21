begin;
create or replace function public.hommio_survey_declarations_by_sn(p_customer bigint,p_channel text,p_sn text,p_as_of timestamptz default null)
returns jsonb language sql stable security definer set search_path='' as $$
 with cutoff as (select coalesce(p_as_of,statement_timestamp()) as t),
 active_route as (
  select r.scope_id,count(*) over() as matches from hi.route r where (r.customer_id,r.channel,r.sn,r.slot)=(p_customer,p_channel,p_sn,'survey.submit')
   and r.starts_at<=statement_timestamp() and (r.ends_at is null or r.ends_at>statement_timestamp())
 ), available as (
  select v.value_json as value,d.description,d.namespace,d.schema_spec,r.scope_id,v.valid_until,v.observed_at,v.available_at,v.id,p.response_id,p.definition_id,p.option_key,
   a.answer_kind as kind,a.choices,case when a.answer_kind='rating' then (d.schema_spec->>'ratingScale')::integer end as scale
  from hi.subject s join active_route ar on ar.matches=1 and s.scope_id=ar.scope_id
  join hi.scope sc on (sc.customer_id,sc.channel,sc.scope_id,sc.state)=(s.customer_id,s.channel,s.scope_id,'active')
  join hi.evidence v on (v.customer_id,v.channel,v.scope_id,v.subject_id,v.purpose,v.kind,v.origin_kind)=(s.customer_id,s.channel,s.scope_id,s.id,'analysis','declared','survey')
  join hi.survey_proof p on (p.customer_id,p.channel,p.scope_id,p.evidence_id)=(v.customer_id,v.channel,v.scope_id,v.id)
  join hi.survey_answer_source a on (a.customer_id,a.channel,a.scope_id,a.receipt_id,a.response_id)=(p.customer_id,p.channel,p.scope_id,p.receipt_id,p.response_id)
  join hi.receipt r on (r.customer_id,r.channel,r.scope_id,r.id,r.primary_subject,r.actor_epoch,r.environment)=(v.customer_id,v.channel,v.scope_id,v.receipt_id,s.id,s.epoch,'demo')
  join hi.definition d on (d.customer_id,d.channel,d.scope_id,d.id)=(v.customer_id,v.channel,v.scope_id,v.definition_id)
  join hi.question_map m on (m.customer_id,m.channel,m.scope_id,m.id)=(p.customer_id,p.channel,p.scope_id,p.map_id)
  join lateral hi.survey_analysis_permission(p_customer,p_channel,s.scope_id,s.id,v.permission_id,r.occurred_at) permit on true
  cross join cutoff where (s.customer_id,s.channel,s.kind,s.sn)=(p_customer,p_channel,'card',p_sn) and s.revoked_at is null and (s.expires_at is null or s.expires_at>statement_timestamp())
   and cutoff.t<=statement_timestamp() and v.observed_at<=cutoff.t and v.available_at<=cutoff.t and v.valid_until>cutoff.t
   and r.expires_at>statement_timestamp() and m.approved_at<=cutoff.t and (m.withdrawn_at is null or m.withdrawn_at>cutoff.t)
   and (v.revoked_at is null or v.revoked_at>cutoff.t) and (d.retired_at is null or d.retired_at>cutoff.t)
   and not exists(select from hi.tombstone t where (t.customer_id,t.channel,t.scope_id,t.purpose)=(r.customer_id,r.channel,r.scope_id,'analysis')
    and t.cut_at<=statement_timestamp() and t.target_digest in (extensions.digest(r.id::text,'sha256'),extensions.digest(s.id::text,'sha256')))
   and (a.answer_kind<>'rating' or (jsonb_typeof(v.value_json)='number' and d.schema_spec->'ratingScale' in ('3'::jsonb,'4'::jsonb,'5'::jsonb,'7'::jsonb,'10'::jsonb)))
 ), stock_candidates as (
  select a.id,a.response_id,a.observed_at,a.available_at,a.valid_until,a.value,o.product_id,title.published_fields->>'title' as title
  from available a cross join cutoff
  join hi.active_catalog_object o on (o.customer_id,o.channel,o.scope_id,o.kind,o.id::text)=(p_customer,p_channel,a.scope_id,'product',a.schema_spec->>'objectId')
  cross join lateral (select v.published_fields,v.withdrawn_at from hi.object_revision v
   where (v.customer_id,v.channel,v.scope_id,v.object_id)=(p_customer,p_channel,a.scope_id,o.id) and v.available_at<=cutoff.t
   order by v.available_at desc,v.revision desc limit 1) title
  where a.namespace='household_stock' and a.schema_spec->>'state'='overstocked' and a.kind='single_choice'
   and title.withdrawn_at is null and lower(title.published_fields->>'status')='active'
   and a.value in ('"still_have_stock"'::jsonb,'"ready_to_restock"'::jsonb,'"unsure"'::jsonb)
   and cutoff.t<a.observed_at+interval '336 hours'
   -- A newer formal answer supersedes this fact before its own background publication.
   -- Use the submitted form and question identity, never infer a value from free text.
   and not exists(select from public.hommio_event e
    join public.hommio_survey_response raw on raw.sn=e.sn and raw.survey_id::text=e.properties->>'survey_id'
     and raw.submission_id::text=e.properties->>'submission_id'
    join hi.question_map m on (m.customer_id,m.channel,m.scope_id,m.survey_id,m.question_id,m.subject_kind)=
     (p_customer,p_channel,a.scope_id,raw.survey_id,raw.question_id,'card')
    join hi.definition mapped on (mapped.customer_id,mapped.channel,mapped.scope_id,mapped.id)=(p_customer,p_channel,a.scope_id,m.definition_id)
    where (e.customer_id,e.channel,e.sn,e.name)=(p_customer,p_channel,p_sn,'complete_survey') and e.occurred_at between a.observed_at and cutoff.t
     and raw.id<>a.response_id and m.reviewed_by is not null and m.approved_at<=cutoff.t
     and mapped.namespace='household_stock' and mapped.schema_spec->>'objectId'=o.id::text
     and exists(select from hi.route rt where (rt.customer_id,rt.channel,rt.scope_id,rt.sn,rt.slot)=(p_customer,p_channel,a.scope_id,p_sn,'survey.submit')
      and rt.starts_at<=e.occurred_at and (rt.ends_at is null or e.occurred_at<rt.ends_at)))
 ), stock as (
  select distinct on (s.product_id) s.* from stock_candidates s
  where not exists(select from stock_candidates other where other.product_id=s.product_id and other.value<>s.value)
  order by s.product_id,s.available_at desc,s.id
 ), grouped as (
  select response_id,definition_id,kind,scale,description,observed_at,max(available_at) as available_at,
   case when kind='multiple_choice' then jsonb_agg(value order by array_position(choices,option_key),id)
        else (jsonb_agg(value order by available_at desc,id)->0) end as value,
   count(distinct option_key)=cardinality(choices) as complete
  from available group by response_id,definition_id,kind,scale,description,observed_at,choices
 ), result as (select * from grouped order by observed_at desc,available_at desc,response_id,definition_id limit 51)
 select case when p_channel='dtc' and exists(select from public.hommio_sn_registered where (customer_id,channel,sn)=(p_customer,p_channel,p_sn)) then
   jsonb_build_object('subject','card','coverage',case when exists(select from result) then 'observed' else 'unknown' end,
   'more',(select count(*)>50 from result),'stock',coalesce((select jsonb_agg(jsonb_build_object(
    'productId',product_id,'title',title,'state',value,'observedAt',observed_at,'availableAt',available_at,
    'validUntil',least(valid_until,observed_at+interval '336 hours'),'evidenceId',id) order by product_id)
    from stock),'[]'::jsonb),'statements',coalesce((select jsonb_agg(jsonb_build_object('label',description,'value',value,
    'observedAt',observed_at,'availableAt',available_at,'answerKind',kind,'complete',complete,'ratingScale',scale) order by observed_at desc,available_at desc,response_id,definition_id) from (select * from result order by observed_at desc,available_at desc,response_id,definition_id limit 50) displayed),'[]')) end
$$;
revoke all on function public.hommio_survey_declarations_by_sn(bigint,text,text,timestamptz) from public,anon,authenticated,service_role;
grant execute on function public.hommio_survey_declarations_by_sn(bigint,text,text,timestamptz) to service_role;
notify pgrst,'reload schema';
commit;
