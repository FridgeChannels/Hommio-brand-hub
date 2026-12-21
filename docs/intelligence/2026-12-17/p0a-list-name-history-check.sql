\set ON_ERROR_STOP on
do $$ begin
 if exists(select from hi.list_delta where customer_id=9017 and sn='DEMO-P0A-QA' and card_sequence<=96 and after_label_key_v1 is not null)
 then raise exception 'unexpected backfill of legacy evidence';end if;
end $$;
do $$ declare result jsonb;
begin
 result:=public.hommio_list_demand_at(9017,'wrong.myshopify.com','DEMO-P0A-QA','90170000-0000-4000-8000-000000000001',statement_timestamp());
 if result is not null then raise exception 'wrong store';end if;
end $$;
begin;
do $$ declare v jsonb; stamp timestamptz; perm uuid;
begin
 select f.available_at into strict stamp from hi.feature f join hi.subject s on (s.customer_id,s.channel,s.scope_id,s.id)=(f.customer_id,f.channel,f.scope_id,f.subject_id)
 where s.customer_id=9017 and s.sn='DEMO-P0A-QA' and f.watermark=96;
 v:=public.hommio_list_demand_at(9017,'hommio-p0a-demo.myshopify.com','DEMO-P0A-QA','90170000-0000-4000-8000-000000000001',stamp);
 if v->>'coverage' is distinct from 'partial' or v->>'missingNameKeys' is distinct from '18' or v->>'productItems' is not null then raise exception 'legacy negatives inferred';end if;
 if public.hommio_list_demand_at(9018,'hommio-p0a-demo.myshopify.com','DEMO-P0A-QA','90170000-0000-4000-8000-000000000001',stamp) is not null
 or public.hommio_list_demand_at(9017,'hommio-p0a-demo.myshopify.com','DEMO-P0A-QA','90170000-0000-4000-8000-000000000001',now()+interval '1 hour') is not null
 or has_function_privilege('authenticated','public.hommio_list_demand_at(bigint,text,text,uuid,timestamptz)','execute') then raise exception 'tenant/future/role boundary';end if;
 select (hi.list_analysis_permission(s)).id into strict perm from hi.subject s where s.customer_id=9017 and s.sn='DEMO-P0A-QA' and (hi.list_analysis_permission(s)).id is not null;
 update hi.permission set revoked_at=clock_timestamp() where id=perm;
 v:=public.hommio_list_demand_at(9017,'hommio-p0a-demo.myshopify.com','DEMO-P0A-QA','90170000-0000-4000-8000-000000000001',stamp);
 if v->>'coverage' is distinct from 'unknown' or v ? 'watermark' or v->>'productItems' is not null then raise exception 'revoked historical read';end if;
end $$;
rollback;
