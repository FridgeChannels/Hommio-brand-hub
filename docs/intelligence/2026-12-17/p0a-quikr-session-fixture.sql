-- Add only demo grants to a dedicated, previously registered purpose-test card.
begin;
select set_config('hommio.test_sn',:'card_sn',true);
do $$ declare c hi.subject; sn_ref text:=current_setting('hommio.test_sn');p hi.permission;
begin
 if sn_ref !~ '^DEMO-P0A-PURPOSE-[A-Z0-9]{1,16}$' then raise exception 'Expected isolated test card';end if;
 select * into strict c from hi.subject where (customer_id,channel,sn,kind)=(9017,'dtc',sn_ref,'card');
 insert into hi.route(customer_id,channel,scope_id,sn,slot,version,starts_at) values(9017,'dtc',c.scope_id,c.sn,'quikr.turn',1,statement_timestamp());
 select * into strict p from hi.permission where (customer_id,channel,scope_id,subject_id,purpose,revision)=(9017,'dtc',c.scope_id,c.id,'analysis',1);
 insert into hi.permission(customer_id,channel,scope_id,subject_id,purpose,policy_version,basis_ref,revision,effective_at,available_at,expires_at,state,supersedes,source_bases)
 values(9017,'dtc',c.scope_id,c.id,'analysis','source-set-v1',gen_random_uuid(),2,statement_timestamp(),statement_timestamp(),p.expires_at,'allow',p.id,
 jsonb_build_object(p.policy_version,p.basis_ref,'local-quikr-analysis-v1',gen_random_uuid()));
 insert into hi.permission(customer_id,channel,scope_id,subject_id,purpose,policy_version,basis_ref,revision,effective_at,available_at,expires_at,state)
 values(9017,'dtc',c.scope_id,c.id,'archive','local-original-demo-v2',gen_random_uuid(),1,statement_timestamp(),statement_timestamp(),p.expires_at,'allow');
end $$;
commit;
