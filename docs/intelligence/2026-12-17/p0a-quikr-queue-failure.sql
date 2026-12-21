begin;
select set_config('hommio.test_sn',:'card_sn',true);
create temp table retry_source as select current_setting('hommio.test_sn') sn,encode(extensions.gen_random_bytes(32),'hex') h,gen_random_uuid() turn_id;
select public.hommio_quikr_conversation(9017,'dtc',sn,h,'open',null,null) from retry_source;
create function pg_temp.block_analytic_job() returns trigger language plpgsql as $$begin
 if new.job_type='quikr_explicit_need' then raise insufficient_privilege using message='isolated queue offline';end if;return new;end $$;
create trigger test_quikr_queue before insert on hi.job for each row execute function pg_temp.block_analytic_job();
create temp table stored as select public.hommio_quikr_conversation(9017,'dtc',sn,h,'text',turn_id,'I want to buy it again.') as response from retry_source;
do $$declare rep jsonb;begin select response into strict rep from stored;
 if rep->>'state' is distinct from 'ready' or rep->>'analysisState' is distinct from 'not_queued' or not exists(select from hi.utterance_source where receipt_id=(rep->>'receiptId')::uuid and state='ready') then raise exception 'Raw source lost with queue offline';end if;
end $$;
drop trigger test_quikr_queue on hi.job;
select public.hommio_quikr_conversation(9017,'dtc',sn,h,'text',turn_id,'I want to buy it again.') from retry_source;
select hi.publish_quikr_needs(100);
do $$declare i hi.interpretation;begin
 select * into strict i from hi.interpretation where receipt_id=(select (response->>'receiptId')::uuid from stored);
 if i.state<>'unknown' or i.payload->>'reason' is distinct from 'signal_unavailable_at_capture' then raise exception 'Replayed using later catalog';end if;
end $$;
rollback;
