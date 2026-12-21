-- Only the dedicated synthetic H02-T stock database; via local-database-drill.py.
begin;
insert into hi.subject(customer_id,channel,scope_id,id,kind,opaque_ref,key_version,started_at)
values(1,'dtc',:'store',:'visitor','visitor','fixture',1,'2026-12-31');
insert into hi.permission(customer_id,channel,scope_id,id,subject_id,purpose,policy_version,basis_ref,revision,effective_at,available_at,expires_at,state)
values(1,'dtc',:'store',:'permit',:'visitor','service','fixture',gen_random_uuid(),1,'2026-12-31','2026-12-31','2027-12-31','allow');
insert into hi.receipt(customer_id,channel,scope_id,id,source_kind,source_key,source_revision,occurred_at,received_at,schema_version,environment,digest,primary_subject,actor_epoch,purpose,permission_id,expires_at,producer_kind,origin_system)
values(1,'dtc',:'store',:'receipt','quikr_question','fixture/question/1',1,'2026-12-31 23:59:00Z','2027-01-01 00:00:00Z',1,'test','fixture',:'visitor',1,'service',:'permit','2027-12-31','consumer','quikr');
insert into hi.receipt_use(customer_id,channel,scope_id,id,receipt_id,source_subject_id,purpose,permission_id,permission_revision,recorded_at)
values(1,'dtc',:'store',:'use',:'receipt',:'visitor','service',:'permit',1,'2027-01-01');
insert into hi.definition(customer_id,channel,scope_id,id,domain,namespace,code,version,subject_kind,data_type,allowed_uses,operators,rule_hash,schema_spec,valid_from,description)
select 1,'dtc',:'store'::uuid,id,domain,'fixture',code,1,'visitor','jsonb','{service}','{}','fixture','{}','2026-12-01','synthetic' from (values(:'meaning'::uuid,'interpretation','turn_intent'),(:'eventdef'::uuid,'event','question')) t(id,domain,code);
insert into hi.fact(customer_id,channel,scope_id,receipt_id,received_at,event_name,definition_id,source_code,properties,validity)
values(1,'dtc',:'store',:'receipt','2027-01-01 00:00:00Z','quikr_question',:'eventdef','fixture','{}','eligible');
insert into hi.job(customer_id,channel,scope_id,id,receipt_id,job_type,dedupe_key,processor_version,input_rev,epoch,priority,status,expires_at)
values(1,'dtc',:'store',:'job',:'receipt','interpret','fixture','v1',1,1,1,'done','2027-02-01');
insert into hi.run(customer_id,channel,scope_id,id,job_id,attempt,processor,version,as_of,started_at,usage_count)
values(1,'dtc',:'store',:'run',:'job',1,'fixture','1','2027-01-01','2027-01-01','{}');
insert into hi.interpretation(customer_id,channel,scope_id,id,receipt_id,subject_id,subject_epoch,receipt_use_id,purpose,definition_id,run_id,revision,state,payload,input_digest,processor_spec_digest,effective_at,available_at,valid_until)
values(1,'dtc',:'store',:'intent',:'receipt',:'visitor',1,:'use','service',:'meaning',:'run',1,'resolved','{"task":"check_availability","attribute":"flavor","value":"vanilla"}','fixture','fixture','2026-12-31 23:59:00Z','2027-01-01 00:01:00Z','2027-01-01 00:05:00Z');
commit;
