-- Roll back the new authority. The existing two-source acceptance card is not required.
begin;
do $$ declare s hi.subject; old hi.permission; combined hi.permission; at_time timestamptz:=clock_timestamp();
begin
 select * into strict s from hi.subject where customer_id=9017 and channel='dtc' and sn='DEMO-P0A-INGREDIENT-V2' and kind='card';
 select * into strict old from hi.permission where customer_id=9017 and subject_id=s.id and purpose='analysis' and revision=1;
 insert into hi.permission(customer_id,channel,scope_id,subject_id,purpose,policy_version,basis_ref,revision,effective_at,available_at,expires_at,state,supersedes,source_bases)
 values(9017,'dtc',s.scope_id,s.id,'analysis','source-set-v1',gen_random_uuid(),2,at_time,at_time,old.expires_at,'allow',old.id,
 jsonb_build_object('local-list-analysis-v1',old.basis_ref,'local-recipe-analysis-v1',gen_random_uuid())) returning * into combined;
end $$;
do $$ declare s hi.subject; o hi.permission; p text;
begin
 select * into strict s from hi.subject where customer_id=9017 and channel='dtc' and sn='DEMO-P0A-INGREDIENT-V2' and kind='card';
 select * into strict o from hi.permission where customer_id=9017 and subject_id=s.id and purpose='analysis' and revision=1;
 foreach p in array array['local-list-analysis-v1','local-recipe-analysis-v1'] loop
  if not exists(select from hi.commerce_permission_at(9017,s.scope_id,s.id,'analysis',p,statement_timestamp())) then raise exception 'source unavailable %',p;end if;
 end loop;
 if exists(select from hi.commerce_permission_at(9017,s.scope_id,s.id,'analysis','local-survey-analysis-v1',statement_timestamp())) then raise exception 'unlisted source available';end if;
 if not exists(select from hi.commerce_permission_at(9017,s.scope_id,s.id,'analysis','local-list-analysis-v1',greatest(o.effective_at,o.available_at)) grant_at_action where grant_at_action.id=o.id) then raise exception 'delayed authorized list action lost its original basis';end if;
 if exists(select from hi.commerce_permission_at(9017,s.scope_id,s.id,'analysis','local-recipe-analysis-v1',o.available_at)) then raise exception 'retroactive grant';end if;
 if public.hommio_demo_recipe_list_report(9017,'dtc',s.sn)->>'coverage' is distinct from 'observed' then raise exception 'prior continuous list history hidden';end if;
end $$;
rollback;
