begin;
do $$
declare c hi.subject; r jsonb; old_count int; expected int; mark bigint;
begin
 select s.* into strict c from hi.subject s where customer_id=9017 and channel='dtc' and kind='card' and sn='DEMO-P0A-QA' and revoked_at is null;
 r:=hi.refresh_list_count(c.customer_id,c.scope_id,c.id);
 if r->>'state' is distinct from 'published' then raise exception 'current publication failed: %',r; end if;
end $$;
do $$
declare c hi.subject; r jsonb; old_count int; expected int;
begin
 select s.* into strict c from hi.subject s where customer_id=9017 and channel='dtc' and kind='card' and sn='DEMO-P0A-QA' and revoked_at is null;
 select count(*) into expected from public.hommio_list_item where customer_id=c.customer_id and sn=c.sn and not purchased;
 r:=public.hommio_list_evidence(c.customer_id,c.channel,c.id,null);
 if r->>'coverage' is distinct from 'known' or (r->>'result')::numeric is distinct from expected then raise exception 'wrong current: %',r; end if;
 select count(*) into old_count from hi.feature where subject_id=c.id;
 perform hi.refresh_list_count(c.customer_id,c.scope_id,c.id);
 if (select count(*) from hi.feature where subject_id=c.id)<>old_count then raise exception 'replay duplicated'; end if;
 update public.hommio_list_item set revision=revision+1 where id=(select id from public.hommio_list_item where customer_id=c.customer_id and sn=c.sn order by id limit 1);
 if public.hommio_list_evidence(c.customer_id,c.channel,c.id,null)->>'coverage' is distinct from 'unknown' then raise exception 'uncaptured mutation presented current'; end if;
 if hi.refresh_list_count(c.customer_id,c.scope_id,c.id)->>'state' is distinct from 'incomplete' then raise exception 'coverage gap ignored'; end if;
 if public.hommio_list_evidence(9018,c.channel,c.id,null) is not null then raise exception 'brand scope'; end if;
 update hi.permission set revoked_at=clock_timestamp() where subject_id=c.id and purpose='analysis';
 r:=public.hommio_list_evidence(c.customer_id,c.channel,c.id,null);
 if r ? 'result' and r->>'result' is not null then raise exception 'revoked result released'; end if;
 raise notice 'PASS live count, replay, uncovered legacy edit, tenant and permission';
end $$;
rollback;
begin;
do $$
declare c hi.subject; f hi.feature; r jsonb;
begin
 select * into strict c from hi.subject where customer_id=9017 and channel='dtc' and sn='DEMO-P0A-QA' and kind='card' and revoked_at is null;
 select v.* into strict f from hi.feature v join hi.definition d on (v.customer_id,v.channel,v.scope_id,v.definition_id)=(d.customer_id,d.channel,d.scope_id,d.id)
 where v.subject_id=c.id and v.is_current and d.code='open_item_count';
 delete from hi.lineage where (customer_id,channel,scope_id,feature_id,slot,evidence_id) in
 (select customer_id,channel,scope_id,feature_id,slot,evidence_id from hi.lineage where feature_id=f.id and slot='list_item_state' limit 1);
 r:=public.hommio_list_evidence(c.customer_id,c.channel,c.id,f.available_at);
 if r->>'coverage' is distinct from 'unknown' then raise exception 'missing source remained readable'; end if;
 if hi.refresh_list_count(c.customer_id,c.scope_id,c.id)->>'state' is distinct from 'incomplete' then raise exception 'revived incomplete feature'; end if;
 raise notice 'PASS incomplete provenance cannot be read or refreshed';
end $$;
rollback;
begin;
do $$
declare c hi.subject; f hi.feature; r jsonb; item_receipt uuid; actor text;
begin
 select * into strict c from hi.subject where customer_id=9017 and sn='DEMO-P0A-QA' and channel='dtc' and kind='card' and revoked_at is null;
 select v.* into strict f from hi.feature v join hi.definition d on (v.customer_id,v.channel,v.scope_id,v.definition_id)=(d.customer_id,d.channel,d.scope_id,d.id)
 where v.subject_id=c.id and v.is_current and d.code='open_item_count';
 if public.hommio_list_evidence_by_sn(9017,'dtc',c.sn,null) is distinct from public.hommio_list_evidence(9017,'dtc',c.id,null)
 or public.hommio_list_evidence_by_sn(9018,'dtc',c.sn,null) is not null or public.hommio_list_evidence_by_sn(9017,'amazon',c.sn,null) is not null then raise exception 'scope mismatch'; end if;
 foreach actor in array array['anon','authenticated','service_role'] loop
  if has_function_privilege(actor,'hi.process_list_count_queue()','execute') then raise exception 'worker exposed'; end if;
  if has_function_privilege(actor,'public.hommio_list_evidence_by_sn(bigint,text,text,timestamptz)','execute') is distinct from (actor='service_role') then raise exception 'read grant'; end if;
 end loop;
 select e.receipt_id into strict item_receipt from hi.lineage l join hi.evidence e on (e.customer_id,e.channel,e.scope_id,e.id)=(l.customer_id,l.channel,l.scope_id,l.evidence_id)
 where l.customer_id=9017 and l.feature_id=f.id and l.slot='list_item_state' limit 1;
 insert into hi.tombstone(customer_id,channel,scope_id,target_digest,purpose,epoch,cut_at,hold_until,reason,request_ref)
 values(9017,'dtc',c.scope_id,extensions.digest(item_receipt::text,'sha256'),'analysis',c.epoch,statement_timestamp(),statement_timestamp()+interval '1 day','local-test',gen_random_uuid());
 r:=public.hommio_list_evidence(9017,'dtc',c.id,f.available_at);
 if r->>'result' is not null or r->>'reason' is distinct from 'evidence_unavailable' then raise exception 'historical value remained available'; end if;
 raise notice 'PASS source removal also hides historical result; channel, brand and three role grants';
end $$;
rollback;
