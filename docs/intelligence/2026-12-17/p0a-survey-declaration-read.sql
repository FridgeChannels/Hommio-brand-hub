-- Local engineering card only. Keep answer text and consumer identifiers outside the report.
with answers as (
  select r.id, r.submission_id, r.survey_id, r.question_id, r.created_at
  from public.hommio_survey_response r
  join public.hommio_survey s on s.id=r.survey_id
  where s.customer_id=9017 and s.channel='dtc' and r.sn='DEMO-P0A-QA'
), source as (
  select a.*, e.id as event_id, e.properties->>'points_awarded' as points_awarded
  from answers a left join public.hommio_event e
    on e.customer_id=9017 and e.channel='dtc' and e.sn='DEMO-P0A-QA'
    and e.name='complete_survey' and e.properties->>'survey_id'=a.survey_id::text
    and e.properties->>'submission_id'=a.submission_id::text
)
select jsonb_pretty(jsonb_build_object(
  'at',statement_timestamp(),'card','DEMO-P0A-QA',
  'source_rows',coalesce((select jsonb_agg(to_jsonb(source) order by created_at,id) from source),'[]'),
  'question_mapping_rows',(select count(*) from hi.question_map m where m.customer_id=9017 and m.channel='dtc'
     and exists(select 1 from answers a where a.survey_id=m.survey_id and a.question_id=m.question_id)),
  'answer_proofs',(select count(*) from hi.survey_proof p where p.customer_id=9017 and p.channel='dtc'
     and exists(select 1 from answers a where p.response_id=a.id and p.submission_id=a.submission_id and p.question_id=a.question_id and p.survey_id=a.survey_id)),
  'tenant_survey_evidence_rows',(select count(*) from hi.evidence where customer_id=9017 and channel='dtc' and origin_kind='survey')
));
