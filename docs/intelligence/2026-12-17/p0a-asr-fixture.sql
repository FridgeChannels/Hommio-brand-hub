begin;
select set_config('hommio.test_sn',:'card_sn',true);
do $$declare c hi.subject; p hi.permission;
begin
 if current_setting('hommio.test_sn') !~ '^DEMO-P0A-PURPOSE-Q[A-Z0-9]{1,15}$' then raise exception 'Dedicated local ASR card required';end if;
 select * into strict c from hi.subject where (customer_id,channel,sn,kind)=(9017,'dtc',current_setting('hommio.test_sn'),'card');
 select * into strict p from hi.permission where (customer_id,channel,scope_id,subject_id,purpose,revision)=(9017,'dtc',c.scope_id,c.id,'analysis',2);
 insert into hi.permission(customer_id,channel,scope_id,subject_id,purpose,policy_version,basis_ref,revision,effective_at,available_at,expires_at,state,supersedes,source_bases)
 values(9017,'dtc',c.scope_id,c.id,'analysis','source-set-v1',gen_random_uuid(),3,statement_timestamp(),statement_timestamp(),p.expires_at,'allow',p.id,
 p.source_bases||jsonb_build_object('local-quikr-transcription-analysis-v1',gen_random_uuid()));
 insert into hi.route(customer_id,channel,scope_id,sn,slot,version,starts_at) values(9017,'dtc',c.scope_id,c.sn,'quikr.transcribe',1,statement_timestamp());
end $$;
commit;
