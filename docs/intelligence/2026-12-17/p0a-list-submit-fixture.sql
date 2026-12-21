begin;
do $$
declare c hi.subject; a hi.permission;
begin
 select s.* into strict c from hi.subject s join hi.scope sc using(customer_id,channel,scope_id) where s.customer_id=9017 and s.sn='DEMO-P0A-QA'
  and s.channel='dtc' and s.kind='card' and s.revoked_at is null and sc.store_ref='hommio-p0a-demo.myshopify.com';
 select * into strict a from hi.permission where customer_id=9017 and subject_id=c.id and purpose='archive' and revision=1 and policy_version='local-quikr-demo-v1';
 insert into hi.permission(customer_id,channel,scope_id,subject_id,purpose,policy_version,basis_ref,revision,effective_at,available_at,expires_at,state,supersedes)
  values(c.customer_id,c.channel,c.scope_id,c.id,'archive','local-original-demo-v2',gen_random_uuid(),2,now(),now(),now()+interval '12 months','allow',a.id),
  (c.customer_id,c.channel,c.scope_id,c.id,'service','local-list-service-v1',gen_random_uuid(),1,now(),now(),now()+interval '12 months','allow',null),
  (c.customer_id,c.channel,c.scope_id,c.id,'analysis','local-list-analysis-v1',gen_random_uuid(),1,now(),now(),now()+interval '12 months','allow',null) on conflict do nothing;
 insert into hi.route(customer_id,channel,scope_id,sn,slot,version,starts_at)
 values(c.customer_id,c.channel,c.scope_id,c.sn,'shopping.manual',1,now()) on conflict do nothing;
 insert into hi.definition(customer_id,channel,scope_id,domain,namespace,code,version,subject_kind,data_type,allowed_uses,operators,
  rule_hash,schema_spec,valid_from,description) values(c.customer_id,c.channel,c.scope_id,'event','shopping','list_submission_result',
  1,'card','object',array['service'],'{}',extensions.digest('local-list-submit-v1','sha256'),'{}',now(),'Shared list outcome after a manual submission') on conflict do nothing;
 insert into hi.definition(customer_id,channel,scope_id,domain,namespace,code,version,subject_kind,data_type,allowed_uses,operators,
  rule_hash,schema_spec,valid_from,description) values(c.customer_id,c.channel,c.scope_id,'event','shopping','list_item_changed',
  1,'card','object',array['analysis'],'{}',extensions.digest('local-list-item-change-v1','sha256'),
  '{"fields":["action","item_id","revision","before_open","after_open","ordinal"]}',now(),'One committed shopping list item mutation') on conflict do nothing;
end $$;
commit;
