-- Synthetic registered card. All writes in this check roll back.
begin;
do $check$
declare
 card constant text:='DEMO-P0A-OPEN'; sid constant uuid:='90170000-0000-4000-8000-000000000041';
 qid constant uuid:='90170000-0000-4000-8000-000000000042';
 op uuid:=gen_random_uuid(); args jsonb; question jsonb; initial jsonb; latest jsonb; result jsonb; n int;
begin
 select v into strict initial from jsonb_array_elements(public.hommio_demo_earn_page_versioned(card)->'surveys') v where v->>'id'=sid::text;
 question:=initial->'questions'->0;
 args:=jsonb_build_array(jsonb_build_object('questionId',qid,'option',question->'options'->>0));
 if length(initial->>'formVersion') is distinct from 64 then raise exception 'missing displayed version'; end if;
 update public.hommio_survey_question set prompt=prompt||' Updated' where survey_id=sid and id=qid;
 result:=public.hommio_demo_submit_earn_versioned(card,sid,op,args,initial->>'formVersion');
 if result->>'state' is distinct from 'changed' then raise exception 'stale form accepted %',result;end if;
 if exists(select from public.hommio_event where properties->>'operation_id'=op::text) then raise exception 'stale submission produced event';end if;
 select v into strict latest from jsonb_array_elements(public.hommio_demo_earn_page_versioned(card)->'surveys') v where v->>'id'=sid::text;
 result:=public.hommio_demo_submit_earn_versioned(card,sid,op,args,latest->>'formVersion');
 if result->>'state' is distinct from 'completed' then raise exception 'submit failed %',result;end if;
 update public.hommio_survey_question set prompt='Changed after submit' where survey_id=sid and id=qid;
 if public.hommio_demo_submit_earn_versioned(card,sid,op,args,latest->>'formVersion') is distinct from result then raise exception 'repeat failed';end if;
 select count(*) into n from public.hommio_event e join hi.survey_submission_form b on (e.customer_id,e.channel,e.id)=(b.customer_id,b.channel,b.event_id)
 join hi.survey_form_version f on (f.customer_id,f.channel,f.survey_id,f.form_version)=(b.customer_id,b.channel,b.survey_id,b.form_version)
 where e.properties->>'operation_id'=op::text and f.questions->0->>'prompt'=latest->'questions'->0->>'prompt';
 if n<>1 then raise exception 'source or frozen history missing %',n;end if;
 if has_table_privilege('authenticated','hi.survey_submission_form','select') or has_function_privilege('anon','public.hommio_demo_submit_earn_versioned(text,uuid,uuid,jsonb,text)','execute') then raise exception 'permission mismatch';end if;
 raise notice 'stale form, normal submission, immutable historic questions, retry and roles passed';
end $check$;
rollback;
