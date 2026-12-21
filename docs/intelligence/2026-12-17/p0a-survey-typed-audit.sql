with all_answers as (
 select e.id as event,r.id as receipt,a.submission_id,a.response_id,a.question_id,a.form_version,a.answer_kind,a.choices,src.answer,src.selected_options
 from public.hommio_event e join hi.receipt r on r.source_key=e.id::text and r.customer_id=e.customer_id and r.channel=e.channel
 join hi.survey_answer_source a on (a.customer_id,a.channel,a.scope_id,a.receipt_id)=(r.customer_id,r.channel,r.scope_id,r.id)
 join public.hommio_survey_response src on (src.id,src.survey_id,src.submission_id,src.sn)=(a.response_id,a.survey_id,a.submission_id,e.sn)
 where e.customer_id=9017 and e.channel='dtc' and e.sn='DEMO-P0A-TYPED' and e.name='complete_survey'
)
select jsonb_pretty(jsonb_build_object('at',statement_timestamp(),'rows',(select jsonb_agg(to_jsonb(a) order by a.answer_kind) from all_answers a),
'brandRead',public.hommio_survey_declarations_by_sn(9017,'dtc','DEMO-P0A-TYPED')));
