\set ON_ERROR_STOP on
begin;
create temp table open_trial as select gen_random_uuid() as canonical,gen_random_uuid() as old_event,
 public.hommio_open_source_report(9017,'dtc','DEMO-P0A-OPEN') as before_report;
select public.hommio_capture_demo_open(9017,'DEMO-P0A-OPEN',canonical) from open_trial;
select public.hommio_record_card_open(9017,'DEMO-P0A-OPEN',old_event) from open_trial;
select public.hommio_capture_demo_open(9017,'DEMO-P0A-OPEN',old_event) from open_trial;
insert into public.hommio_event(id,customer_id,channel,sn,name,occurred_at,properties)
 select gen_random_uuid(),9017,'dtc','DEMO-P0A-OPEN','open_card',clock_timestamp(),props
 from (values ('{"source":"registered_card","environment":"production"}'::jsonb),
 ('{"sample":true}'),('{"demo":true}'),('{"environment":"preview"}')) f(props);
do $$ declare actual jsonb; prior jsonb;batch jsonb;
begin
 select before_report into strict prior from open_trial;
 actual:=public.hommio_open_source_report(9017,'dtc','DEMO-P0A-OPEN');batch:=public.hommio_open_source_report(9017,'dtc',null);
 if (actual->>'verifiedDemoOpens')::int<>(prior->>'verifiedDemoOpens')::int+1
 or (actual->>'unknownSourceOpens')::int<>(prior->>'unknownSourceOpens')::int+2 or actual->>'liveOpens' is not null
 or batch->'periods' is distinct from actual->'periods' or (actual->>'openedDemoCards')::int<>1
 then raise exception 'source separation mismatch %',actual;end if;
 if exists(select from hi.receipt,open_trial where source_key=old_event::text and source_kind='registered_open') then raise exception 'retry upgraded legacy source';end if;
 if public.hommio_open_source_report(1,'dtc','DEMO-P0A-OPEN') is not null or has_function_privilege('authenticated','public.hommio_capture_demo_open(bigint,text,uuid)','execute')
 or has_function_privilege('anon','public.hommio_open_source_report(bigint,text,text)','execute') then raise exception 'tenant or role crossed';end if;
end $$;
-- An invalidated source is never used as a positive.
update public.hommio_event set properties=properties||'{"new":"value"}'::jsonb where id=(select canonical from open_trial);
do $$ declare v jsonb;begin
 select public.hommio_open_source_report(9017,'dtc','DEMO-P0A-OPEN') into v;
 if v->'verifiedDemoOpens' is distinct from (select before_report->'verifiedDemoOpens' from open_trial) then raise exception 'changed event counted';end if;
end $$;
update hi.permission set revoked_at=clock_timestamp() where customer_id=9017 and policy_version='local-open-analysis-v1' and purpose='analysis';
do $$ declare v jsonb;begin
 v:=public.hommio_open_source_report(9017,'dtc',null);
 if v->>'eligibleDemoCards' is distinct from '0' or v->>'demoCardOpenRate' is not null or v->>'unknownSourceOpens' is not null
 or v->>'verifiedDemoOpens' is not null then raise exception 'zero denominator or revocation';end if;
end $$;
rollback;
-- Deliberately stop the observer for one write; the consumer event must commit within this test transaction.
begin;
create temp table observer_fault as select gen_random_uuid() as id;
create function pg_temp.refuse_open_receipt() returns trigger language plpgsql as $$ begin raise check_violation;end $$;
create trigger qa_refuse_open_receipt before insert on hi.receipt for each row when (new.source_kind='registered_open') execute function pg_temp.refuse_open_receipt();
do $$ declare id_to_test uuid; v jsonb;
begin
 select id into id_to_test from observer_fault;
 v:=public.hommio_capture_demo_open(9017,'DEMO-P0A-OPEN',id_to_test);
 if v is distinct from '{"outcome":"recorded","provenance":"unavailable"}'::jsonb then raise exception 'open not preserved';end if;
 if (select count(*) from public.hommio_event where id=id_to_test and name='open_card')<>1
 or exists(select from hi.receipt where source_kind='registered_open' and source_key=id_to_test::text)
 then raise exception 'partial write or lost event';end if;
end $$;
rollback;
