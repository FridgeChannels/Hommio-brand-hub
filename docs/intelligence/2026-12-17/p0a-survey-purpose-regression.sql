-- Isolated only. Each test change rolls back; retain original grants and proof rows.
begin;
update hi.permission p set revoked_at=clock_timestamp()
from hi.subject s where (s.customer_id,s.channel,s.scope_id,s.id)=(p.customer_id,p.channel,p.scope_id,p.subject_id)
 and s.customer_id=9017 and s.sn='DEMO-P0A-DECLARED' and p.policy_version='local-survey-analysis-v1';
do $$declare d jsonb;
begin
 select public.hommio_survey_declarations_by_sn(9017,'dtc','DEMO-P0A-DECLARED',min(available_at)) into d
 from hi.evidence where customer_id=9017 and origin_kind='survey';
 if d->>'coverage' is distinct from 'unknown' or public.hommio_survey_declarations_by_sn(9017,'dtc','DEMO-P0A-DECLARED')->>'coverage' is distinct from 'unknown' then raise exception 'withdrawn analysis disclosed';end if;
end $$;
rollback;
begin;
do $$declare s hi.subject; r hi.route; f jsonb; args jsonb; reply jsonb; op uuid:=gen_random_uuid(); rec uuid; uses text[];
begin
 select * into strict s from hi.subject where customer_id=9017 and channel='dtc' and sn='DEMO-P0A-OPEN' and kind='card' and revoked_at is null;
 insert into hi.route(customer_id,channel,scope_id,sn,slot,version,starts_at) values(s.customer_id,s.channel,s.scope_id,s.sn,'survey.submit',1,transaction_timestamp());
 insert into hi.permission(customer_id,channel,scope_id,subject_id,purpose,policy_version,basis_ref,revision,effective_at,available_at,expires_at,state)
 select s.customer_id,s.channel,s.scope_id,s.id,'service','local-survey-service-v1',gen_random_uuid(),coalesce(max(revision),0)+1,
  transaction_timestamp(),transaction_timestamp(),transaction_timestamp()+interval '1 hour','allow' from hi.permission where subject_id=s.id and purpose='service';
 select v into strict f from jsonb_array_elements(public.hommio_demo_earn_page_versioned(s.sn)->'surveys') v where v->>'id'='90170000-0000-4000-8000-000000000041';
 args:=jsonb_build_array(jsonb_build_object('questionId',f->'questions'->0->>'id','option','Vanilla'));
 reply:=public.hommio_demo_submit_earn_versioned(s.sn,(f->>'id')::uuid,op,args,f->>'formVersion');
 if reply->>'state' is distinct from 'completed' then raise exception 'original submission failed';end if;
 select receipt.id into strict rec from public.hommio_event e join hi.receipt receipt on receipt.source_key=e.id::text and receipt.customer_id=e.customer_id
 where e.properties->>'operation_id'=op::text and e.customer_id=s.customer_id;
 select array_agg(purpose) into uses from hi.receipt_use where receipt_id=rec;
 if uses is distinct from array['service'] then raise exception 'wrong uses %',uses;end if;
 if exists(select from hi.survey_choice_inputs where receipt_id=rec) then raise exception 'service-only source admitted for analysis';end if;
 if not exists(select from hi.survey_answer_source where receipt_id=rec) then raise exception 'missing service fact';end if;
end $$;
rollback;
begin;
do $$declare m hi.question_map; refused boolean:=false;
begin
 select * into strict m from hi.question_map where customer_id=9017 and reviewed_by='local-engineering-review' and value_code='vanilla';
 begin perform hi.revise_survey_mapping(m.customer_id,m.channel,m.scope_id,m.id,'stale_update','qa');exception when serialization_failure then refused:=true;end;
 if not refused then raise exception 'stale approval replaced';end if;
 if has_table_privilege('authenticated','hi.survey_answer_source','select') or has_function_privilege('service_role','hi.revise_survey_mapping(bigint,text,uuid,uuid,text,text)','execute') then raise exception 'direct permissions mismatch';end if;
 if hi.publish_survey_declarations(50)<>0 then raise exception 'duplicate publication';end if;
end $$;
rollback;
