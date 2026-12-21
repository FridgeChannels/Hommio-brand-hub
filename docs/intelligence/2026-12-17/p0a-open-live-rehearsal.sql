\set ON_ERROR_STOP on
begin;
-- Synthetic positive in a rolled-back transaction; the ordinary HTTP endpoint is always demo.
update hi.permission set policy_version=replace(policy_version,'local-open-','open-')
 where customer_id=9017 and policy_version in ('local-open-service-v1','local-open-analysis-v1')
 and subject_id=(select id from hi.subject where customer_id=9017 and kind='card' and sn='DEMO-P0A-OPEN');
create temp table live_test(id uuid primary key);
insert into live_test values(gen_random_uuid());
select hi.capture_registered_open(9017,'DEMO-P0A-OPEN',id,'live') from live_test;
select public.hommio_capture_demo_open(9017,'DEMO-P0A-OPEN',gen_random_uuid());
do $$ declare v jsonb;begin
 if not exists(select from hi.receipt r join live_test e on r.business_event=e.id where r.environment='live' and r.source_key=e.id::text and r.source_kind='registered_open') then raise exception 'no traceable live source';end if;
 v:=public.hommio_open_source_report(9017,'dtc','DEMO-P0A-OPEN');
 if v->>'liveOpens' is distinct from '1' or v->>'liveCoverage' is distinct from 'observed'
 or v->>'verifiedDemoOpens' is not null or v->>'eligibleLiveCards' is distinct from '1'
 then raise exception 'wrong live/demo counts %',v;end if;
 if has_function_privilege('service_role','hi.capture_registered_open(bigint,text,uuid,text)','execute') then raise exception 'service can choose live mode';end if;
end $$;
rollback;
