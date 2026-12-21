-- Independent of authentication fixtures. Compare the same card before and after adding a
-- recipe policy revision. The original list permission is left unrevoked; everything rolls back.
begin;
create temporary table observations(step text primary key,list_available boolean,recipe_available boolean,original_revoked boolean);
create temporary view current_grants as
 select s.id,s.scope_id,
 exists(select from hi.commerce_permission_at(9017,s.scope_id,s.id,'analysis','local-list-analysis-v1',statement_timestamp())) list_available,
 exists(select from hi.commerce_permission_at(9017,s.scope_id,s.id,'analysis','local-recipe-analysis-v1',statement_timestamp())) recipe_available,
 (select revoked_at is not null from hi.permission p where p.customer_id=9017 and p.subject_id=s.id and policy_version='local-list-analysis-v1' and p.revision=1) original_revoked
 from hi.subject s where s.customer_id=9017 and s.channel='dtc' and s.kind='card' and s.sn='DEMO-P0A-INGREDIENT-V2';
insert into observations select 'before',list_available,recipe_available,original_revoked from current_grants;
insert into hi.permission(customer_id,channel,scope_id,subject_id,purpose,policy_version,basis_ref,revision,effective_at,available_at,expires_at,state,supersedes)
select p.customer_id,p.channel,p.scope_id,p.subject_id,p.purpose,'local-recipe-analysis-v1',gen_random_uuid(),p.revision+1,clock_timestamp(),clock_timestamp(),p.expires_at,'allow',p.id
from current_grants g join hi.permission p on (p.customer_id,p.channel,p.scope_id,p.subject_id,p.purpose,p.revision)=(9017,'dtc',g.scope_id,g.id,'analysis',1)
where p.policy_version='local-list-analysis-v1';
insert into observations select 'after',list_available,recipe_available,original_revoked from current_grants;
select jsonb_pretty(jsonb_build_object('at',statement_timestamp(),'card','DEMO-P0A-INGREDIENT-V2','sameCard',true,'scope','rollback-only synthetic permission revision',
 'observations',(select jsonb_agg(to_jsonb(o) order by step desc) from observations o),
 'existingListReportAfterRevision',public.hommio_demo_recipe_list_report(9017,'dtc','DEMO-P0A-INGREDIENT-V2')->>'coverage'));
rollback;
