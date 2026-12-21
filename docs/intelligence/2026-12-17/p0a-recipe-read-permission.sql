begin;
do $$ declare sn constant text:='DEMO-P0A-RECIPE'; recipe constant uuid:='90170000-0000-4000-8000-000000000021'; visit uuid:=gen_random_uuid(); opening jsonb;
begin
 if has_function_privilege('anon','public.hommio_demo_recipe_observe(text,uuid,uuid,uuid)','execute') or
 has_function_privilege('authenticated','public.hommio_demo_recipe_report(bigint,text,text,timestamptz)','execute') then raise exception 'exposed rpc';end if;
 if public.hommio_demo_recipe_report(1,'dtc',sn) is not null or public.hommio_demo_recipe_report(9017,'amazon',sn) is not null then raise exception 'brand/channel leak';end if;
 if public.hommio_demo_recipe_observe(sn,gen_random_uuid(),visit,null) is not null then raise exception 'unpublished recipe observed';end if;
 update hi.permission p set revoked_at=clock_timestamp() from hi.subject s where
 (s.customer_id,s.channel,s.scope_id,s.id)=(p.customer_id,p.channel,p.scope_id,p.subject_id) and s.sn='DEMO-P0A-RECIPE' and p.policy_version='local-recipe-analysis-v1';
 -- Make the revocation precede statement_timestamp() in this transaction's following statement.
end $$;
do $$ declare result jsonb; opened jsonb; receipt_id uuid;cutoff timestamptz;
begin
 select max(received_at) into cutoff from hi.receipt where customer_id=9017 and source_kind='recipe_read_5s';
 result:=public.hommio_demo_recipe_report(9017,'dtc','DEMO-P0A-RECIPE',cutoff);
 if result->>'coverage' is distinct from 'unknown' then raise exception 'revoked historical facts visible';end if;
 opened:=public.hommio_demo_recipe_observe('DEMO-P0A-RECIPE','90170000-0000-4000-8000-000000000021',gen_random_uuid(),null);
 receipt_id:=(opened->>'eventId')::uuid;
 if receipt_id is null or (select array_agg(u.purpose) from hi.receipt_use u join hi.receipt r on (r.customer_id,r.channel,r.scope_id,r.id)=(u.customer_id,u.channel,u.scope_id,u.receipt_id) where r.customer_id=9017 and r.origin_action_ref=opened->>'eventId') is distinct from array['service']
 then raise exception 'service-only boundary failed';end if;
end $$;
rollback;
