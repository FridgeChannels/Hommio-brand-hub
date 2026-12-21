-- Full submit, archive, worker and brand read, all in one rollback. Browser card stays available.
begin;
-- A fresh survey inside the transaction keeps this check reusable after the real card completes its own survey.
insert into public.hommio_survey(id,customer_id,channel,title,starts_at,ends_at,points,max_points,lifecycle_state,sn_groups)
select '90170000-0000-4000-8000-000000008312',customer_id,channel,'Rollback typed survey',now()-interval '1 minute',now()+interval '1 day',points,max_points,lifecycle_state,sn_groups
from public.hommio_survey where id='90170000-0000-4000-8000-000000008302';
insert into public.hommio_survey_question(survey_id,prompt,required,position,options,question_type,rating_scale)
select '90170000-0000-4000-8000-000000008312',prompt,required,position,options,question_type,rating_scale
from public.hommio_survey_question where survey_id='90170000-0000-4000-8000-000000008302';
create temporary table test_submission as
select f as form,gen_random_uuid() as operation from jsonb_array_elements(public.hommio_demo_earn_page_versioned('DEMO-P0A-TYPED')->'surveys') f
 where f->>'id'='90170000-0000-4000-8000-000000008312';
create temporary table test_result as
select public.hommio_demo_submit_earn_versioned('DEMO-P0A-TYPED',(form->>'id')::uuid,operation,
 jsonb_build_array(jsonb_build_object('questionId',form->'questions'->0->>'id','options',jsonb_build_array('Cocoa','Vanilla')),
 jsonb_build_object('questionId',form->'questions'->1->>'id','rating',4)),form->>'formVersion') as result from test_submission;
do $$ begin
 if (select result->>'state' from test_result) is distinct from 'completed' or (select (result->>'points')::int from test_result)<>2 then raise exception 'original submit failed';end if;
end $$;
create temporary table answer_rows as select a.* from hi.survey_answer_source a join hi.receipt r on r.id=a.receipt_id
join public.hommio_event e on e.customer_id=r.customer_id and e.id::text=r.source_key join test_submission t on e.properties->>'operation_id'=t.operation::text
where a.customer_id=9017 and a.survey_id='90170000-0000-4000-8000-000000008312';
do $$ begin
 if (select count(*) from answer_rows)<>2 or (select count(distinct receipt_id) from answer_rows)<>1 then raise exception 'wrong source grain';end if;
 if not exists(select from answer_rows where answer_kind='rating' and choices=array['4']) or not exists(select from answer_rows where answer_kind='multiple_choice' and choices @>array['Vanilla','Cocoa'] and cardinality(choices)=2) then raise exception 'answer shape changed';end if;
end $$;
insert into hi.definition(customer_id,channel,scope_id,domain,namespace,code,version,subject_kind,data_type,allowed_uses,operators,rule_hash,schema_spec,ttl,valid_from,description)
select customer_id,channel,scope_id,'property','survey_typed_regression',answer_kind,1,'card',case answer_kind when 'rating' then 'integer' else 'text' end,array['analysis'],array['eq'],
 extensions.digest(answer_kind,'sha256'),case answer_kind when 'rating' then '{"ratingScale":5}'::jsonb else '{"cardinality":"many"}'::jsonb end,interval '30 days',clock_timestamp(),'Regression '||answer_kind from answer_rows;
create function pg_temp.approve(choice text) returns void language sql as $$
 insert into hi.question_map(customer_id,channel,scope_id,survey_id,question_id,question_rev,option_key,value_code,definition_id,subject_kind,ttl,snapshot_hash,approved_at,reviewed_by)
 select a.customer_id,a.channel,a.scope_id,a.survey_id,a.question_id,a.question_rev,choice,lower(choice),d.id,'card',interval '30 days',decode(a.form_version,'hex'),clock_timestamp(),'local-typed-test'
 from answer_rows a join hi.definition d on (d.customer_id,d.channel,d.scope_id,d.namespace,d.code)=(a.customer_id,a.channel,a.scope_id,'survey_typed_regression',a.answer_kind) where choice=any(a.choices);
$$;
select pg_temp.approve('4'),pg_temp.approve('Cocoa');
select hi.publish_survey_declarations(50);
create temporary view typed_read as select x from jsonb_array_elements(public.hommio_survey_declarations_by_sn(9017,'dtc','DEMO-P0A-TYPED')->'statements') x where x->>'label' like 'Regression %';
do $$ begin
 if not exists(select from typed_read where x->>'answerKind'='rating' and x->'value'='4'::jsonb and x->'ratingScale'='5'::jsonb) then raise exception 'missing numeric 4 out of 5';end if;
 if not exists(select from typed_read where x->'value'='["cocoa"]'::jsonb and x->'complete'='false'::jsonb) then raise exception 'partial review hidden or overcounted';end if;
end $$;
select pg_temp.approve('Vanilla');
select hi.publish_survey_declarations(50);
do $$ begin
 if (select count(*) from typed_read)<>2 or not exists(select from typed_read where x->>'answerKind'='multiple_choice'
 and x->'value' @> '["vanilla","cocoa"]'::jsonb and jsonb_array_length(x->'value')=2 and x->'complete'='true'::jsonb) then raise exception 'two selected options lost';end if;
 if hi.publish_survey_declarations(50)<>0 then raise exception 'retry increased claims';end if;
 raise notice 'Two answers, one receipt, partial then complete group, numeric 4/5, replay passed';
end $$;
rollback;
