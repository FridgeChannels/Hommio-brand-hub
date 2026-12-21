begin;
do $$ declare s hi.subject; old hi.permission; combined hi.permission; basis uuid:=gen_random_uuid(); n timestamptz:=clock_timestamp();
begin
 if hi.valid_source_bases('source-set-v1','analysis','allow',jsonb_build_object('local-list-service-v1',basis)) or
 hi.valid_source_bases('source-set-v1','analysis','allow','{}') or
 hi.valid_source_bases('source-set-v1','analysis','allow','{"local-list-analysis-v1":"no evidence"}') or
 hi.valid_source_bases('local-list-analysis-v1','analysis','allow','{}') or
 hi.valid_source_bases('source-set-v1','archive','allow',jsonb_build_object('local-list-archive-v1',basis))
 then raise exception 'Malformed or cross-purpose basis accepted';end if;
 select * into strict s from hi.subject where customer_id=9017 and sn='DEMO-P0A-INGREDIENT-V2' and kind='card';
 select * into strict old from hi.permission where subject_id=s.id and purpose='analysis' and revision=1;
 insert into hi.permission(customer_id,channel,scope_id,subject_id,purpose,policy_version,basis_ref,revision,effective_at,available_at,expires_at,state,supersedes,source_bases)
 values(9017,'dtc',s.scope_id,s.id,'analysis','source-set-v1',basis,2,n,n-interval '7 days',old.expires_at,'allow',old.id,jsonb_build_object('local-list-analysis-v1',old.basis_ref))
 returning * into combined;
 if combined.available_at<statement_timestamp() then raise exception 'Backdated availability';end if;
 begin
  update hi.permission set source_bases=source_bases||jsonb_build_object('local-recipe-analysis-v1',basis) where id=combined.id;
  raise exception 'Mutable source set';
 exception when check_violation then null;end;
 begin
  delete from hi.permission where id=combined.id;raise exception 'Prior revision could reappear';
 exception when check_violation then null;end;
 begin
  update hi.permission set policy_version='source-set-v1',source_bases=combined.source_bases where id=old.id;raise exception 'Rewrote original authority';
 exception when check_violation then null;end;
 if exists(select from hi.continuous_source_permission(1,'dtc',s.scope_id,s.id,'analysis',old.id,n,'local-list-analysis-v1')) or
 exists(select from hi.continuous_source_permission(9017,'dtc',gen_random_uuid(),s.id,'analysis',old.id,n,'local-list-analysis-v1'))
 then raise exception 'Cross-tenant grant';end if;
 if has_schema_privilege('authenticated','hi','usage') and has_table_privilege('authenticated','hi.permission','insert') then raise exception 'Unrestricted source writer';end if;
end $$;
rollback;
