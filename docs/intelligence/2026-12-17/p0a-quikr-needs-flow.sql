begin;
select set_config('hommio.test_sn',:'card_sn',true);
create temp table flow as select current_setting('hommio.test_sn') sn,encode(extensions.gen_random_bytes(32),'hex') handle,gen_random_uuid() op;
select public.hommio_quikr_conversation(9017,'dtc',sn,handle,'open',null,null) from flow;
-- Analysis-only must work without retaining an original.
update hi.permission set revoked_at=statement_timestamp() where customer_id=9017 and channel='dtc' and subject_id=(select id from hi.subject where customer_id=9017 and kind='card' and sn=current_setting('hommio.test_sn')) and purpose='archive';
select public.hommio_quikr_conversation(9017,'dtc',sn,handle,'text',op,'I want to buy the vanilla oat bites again.') from flow;
create temp view accepted as select r.* from hi.receipt r join flow f on r.origin_action_ref=f.op::text where r.customer_id=9017 and r.channel='dtc' and r.environment='demo';
do $$declare r hi.receipt;begin select * into strict r from accepted;
 if exists(select from hi.utterance_source where receipt_id=r.id) or not exists(select from hi.job j where j.receipt_id=r.id and j.status='queued' and j.job_type='quikr_explicit_need')
 or exists(select from hi.job j where j.receipt_id=r.id and j.watermark::text ilike '%vanilla%') then raise exception 'Wrong analysis-only input';end if;
end $$;
savepoint scope_cut;
update hi.permission set revoked_at=statement_timestamp() where id=(select permission_id from accepted);
select hi.publish_quikr_needs(100);
do $$begin if exists(select from hi.interpretation where receipt_id=(select id from accepted)) then raise exception 'Published after analysis cutoff';end if;end $$;
rollback to scope_cut;
select hi.publish_quikr_needs(100);
select hi.publish_quikr_needs(100);
do $$declare r hi.receipt; i hi.interpretation; item jsonb;begin select * into strict r from accepted;
 select * into strict i from hi.interpretation where receipt_id=r.id;
 select x into strict item from jsonb_array_elements(public.hommio_quikr_sessions_by_sn(9017,'dtc',current_setting('hommio.test_sn'))->'sessions') x where x->>'sessionRef'=r.session_id::text;
 if i.payload->>'sessionRef' is distinct from r.session_id::text or i.payload->>'unit' is distinct from 'session'
 or item->>'need' is distinct from 'ready_to_reorder' or i.valid_until>r.occurred_at+interval '24 hours'
 or i.run_id is null or i.input_digest<>r.digest or i.payload->>'objectRevision' is null then raise exception 'Contract/provenance failure: %',item;end if;
 if has_function_privilege('service_role','hi.publish_quikr_needs(integer)','execute') then raise exception 'Worker available to public API role';end if;
end $$;
select public.hommio_quikr_conversation(9017,'dtc',sn,handle,'text',gen_random_uuid(),'If it goes on sale I want to buy it again.') from flow;
do $$begin if exists(select from jsonb_array_elements(public.hommio_quikr_sessions_by_sn(9017,'dtc',current_setting('hommio.test_sn'))->'sessions') x where x->>'sessionRef'=(select session_id::text from accepted) and x->>'need' is not null) then raise exception 'Previous need visible while new turn pending';end if;end $$;
-- Simulate the consumer leaving before the next scheduled worker tick.
select public.hommio_quikr_conversation(9017,'dtc',sn,handle,'close',null,null) from flow;
select hi.publish_quikr_needs(100);
do $$begin if (select count(*) from hi.interpretation i join hi.receipt r on (r.customer_id,r.channel,r.scope_id,r.id)=(i.customer_id,i.channel,i.scope_id,i.receipt_id)
 where r.session_id=(select session_id from accepted))<>2 then raise exception 'Late worker discarded authorized history after normal session close';end if;end $$;
do $$begin if not exists(select from jsonb_array_elements(public.hommio_quikr_sessions_by_sn(9017,'dtc',current_setting('hommio.test_sn'))->'sessions') x where x->>'sessionRef'=(select session_id::text from accepted) and x->>'need' is null and x->>'needState'='ended') then raise exception 'Close failed to end need';end if;raise notice 'PASS analysis-only, pending, cutoff, replay, session, provenance and end';end $$;
rollback;
