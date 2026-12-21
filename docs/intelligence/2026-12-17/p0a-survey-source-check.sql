-- No backdated attribution for the existing survey with zero card-level permissions.
begin;
do $$ begin
 if to_regprocedure('hi.capture_survey_answer_source()') is null then raise exception 'missing actual submit capture';end if;
 if exists(select from hi.survey_answer_source a join hi.receipt r using(customer_id,channel,scope_id)
  where r.id=a.receipt_id and r.source_key='e03394aa-9ee2-4b52-90f5-a1359bbea91c') then raise exception 'unconsented source backfilled';end if;
 if not exists(select from pg_trigger where tgrelid='hi.survey_submission_form'::regclass and tgfoid='hi.capture_survey_answer_source()'::regprocedure and tgenabled='O') then raise exception 'source capture disconnected';end if;
 if has_table_privilege('authenticated','hi.survey_answer_source','select') or has_table_privilege('service_role','hi.survey_answer_source','insert') then raise exception 'source exposed';end if;
end $$;
rollback;
