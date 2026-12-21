-- Local test approval. No real brand or third-party approval is represented.
begin;
do $$declare a hi.survey_answer_source; def uuid; n int;
begin
 select src.* into strict a from hi.survey_answer_source src join hi.receipt r on r.id=src.receipt_id and r.source_key='f84a49e6-9cde-4511-a32b-01ba13bdd881'
 where src.customer_id=9017 and src.channel='dtc' and src.choices=array['Vanilla'];
 insert into hi.definition(customer_id,channel,scope_id,domain,namespace,code,version,subject_kind,data_type,allowed_uses,operators,rule_hash,schema_spec,ttl,valid_from,description)
 values(a.customer_id,a.channel,a.scope_id,'property','survey','reported_flavor',1,'card','text',array['analysis'],array['eq'],extensions.digest('survey-reported-flavor-v1','sha256'),
 '{"valuesFrom":"reviewed_question_map"}',interval '30 days',clock_timestamp(),'Flavor selected on the survey') returning id into def;
 insert into hi.question_map(customer_id,channel,scope_id,survey_id,question_id,question_rev,option_key,value_code,definition_id,subject_kind,ttl,snapshot_hash,approved_at,reviewed_by)
 values(a.customer_id,a.channel,a.scope_id,a.survey_id,a.question_id,a.question_rev,'Vanilla','vanilla',def,'card',interval '30 days',decode(a.form_version,'hex'),clock_timestamp(),'local-engineering-review');
end $$;
commit;
