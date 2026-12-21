-- Test fixture only. The source-set's top-level basis and each newly enabled source
-- are synthetic, newly issued evidence. A continuing source retains its previous basis.
begin;
set local hommio.engineering_test_sn=:'card_sn';
set local hommio.engineering_transition=:'stage';
do $$ declare card_sn text:=current_setting('hommio.engineering_test_sn'); step text:=current_setting('hommio.engineering_transition');
 s hi.subject; p hi.permission; purpose_name text; entries jsonb; next_rev integer; list_key text; recipe_key text;
begin
 if card_sn !~ '^DEMO-P0A-PURPOSE-[0-9A-Z]{1,16}$' or step not in ('both','list_only','withdraw','resume') then raise exception 'Invalid fixture';end if;
 select * into strict s from hi.subject where (customer_id,channel,sn,kind)=(9017,'dtc',card_sn,'card');
 foreach purpose_name in array array['service','analysis'] loop
  if purpose_name='service' and step<>'both' then continue;end if;
  select * into strict p from hi.permission where (customer_id,channel,scope_id,subject_id,purpose)=(9017,'dtc',s.scope_id,s.id,purpose_name) order by revision desc limit 1 for update;
  next_rev:=case step when 'both' then 2 when 'list_only' then 3 when 'withdraw' then 4 else 5 end;
  if p.revision<>next_rev-1 then raise exception 'Unexpected prior revision';end if;
  list_key:='local-list-'||purpose_name||'-v1';recipe_key:='local-recipe-'||purpose_name||'-v1';
  entries:=case step when 'both' then jsonb_build_object(list_key,p.basis_ref,recipe_key,gen_random_uuid())
   when 'list_only' then jsonb_build_object(list_key,p.source_bases->list_key) when 'withdraw' then '{}'
   else jsonb_build_object(list_key,gen_random_uuid(),recipe_key,gen_random_uuid()) end;
  insert into hi.permission(customer_id,channel,scope_id,subject_id,purpose,policy_version,basis_ref,revision,effective_at,available_at,expires_at,state,supersedes,source_bases)
  values(9017,'dtc',s.scope_id,s.id,purpose_name,'source-set-v1',gen_random_uuid(),next_rev,clock_timestamp(),clock_timestamp(),
  p.expires_at,case when step='withdraw' then 'withdrawn' else 'allow' end,p.id,entries);
 end loop;
end $$;
commit;
