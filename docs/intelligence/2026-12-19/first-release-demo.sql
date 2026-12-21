-- Local engineering card only. This fixture is separate from release SQL.
begin;
do $$declare
 c hi.subject;g hi.permission;actor uuid;sc uuid:='81196562-ac21-40b1-a328-ab0d48025405'; use_source constant text:='p0a-actions-analysis-v1';
begin
 select s.* into strict c from hi.subject s join hi.scope store using(customer_id,channel,scope_id)
 where (s.customer_id,s.channel,s.scope_id,s.sn,s.kind,store.store_ref)=(9017,'dtc',sc,'DEMO-P0A-COMMERCE','card','hommio-p0a-demo.myshopify.com');
 select auth_user_id into strict actor from public.customer where id=9017 and status=1;
 if not exists(select from hi.control where (customer_id,channel,scope_id,placement,feature)=(9017,'dtc',sc,'registered_card','p0a')) then
 insert into hi.control(customer_id,channel,scope_id,placement,feature,mode,revision,limits,approved_by,effective_at)
 values(9017,'dtc',sc,'registered_card','p0a','observe',1,'{"environment":"demo"}',actor,statement_timestamp());end if;
 insert into hi.route(customer_id,channel,scope_id,sn,slot,version,starts_at) values(9017,'dtc',sc,c.sn,'p0a.collect',1,statement_timestamp()) on conflict do nothing;
 insert into hi.definition(customer_id,channel,scope_id,domain,namespace,code,version,subject_kind,data_type,allowed_uses,operators,rule_hash,schema_spec,valid_from,description)
 values(9017,'dtc',sc,'event','p0a','consumer_action',1,'card','object',array['analysis'],'{}',extensions.digest('p0a-observation-v1','sha256'),
 '{"environment":"demo"}',statement_timestamp(),'First-party card action') on conflict do nothing;
 select * into strict g from hi.permission where (customer_id,channel,scope_id,subject_id,purpose)=(9017,'dtc',sc,c.id,'analysis') order by revision desc limit 1;
 if not hi.policy_grants_source(g.policy_version,g.source_bases,use_source) then
 insert into hi.permission(customer_id,channel,scope_id,subject_id,purpose,revision,basis_ref,policy_version,state,effective_at,available_at,expires_at,supersedes,source_bases)
 values(9017,'dtc',sc,c.id,'analysis',g.revision+1,gen_random_uuid(),'source-set-v1','allow',statement_timestamp(),statement_timestamp(),g.expires_at,g.id,
 coalesce(g.source_bases,jsonb_build_object(g.policy_version,g.basis_ref))||jsonb_build_object(use_source,gen_random_uuid()));end if;
end $$;
commit;
