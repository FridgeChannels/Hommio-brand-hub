-- Existing dedicated fixture, all changes rolled back.
begin;
select set_config('hommio.test_sn',:'card_sn',true);
do $$declare sn text:=current_setting('hommio.test_sn'); h text:=encode(extensions.gen_random_bytes(32),'hex'); other text:=encode(extensions.gen_random_bytes(32),'hex'); op uuid:=gen_random_uuid();
 a jsonb; b jsonb; r hi.receipt; sid uuid;
begin
 a:=public.hommio_quikr_conversation(9017,'dtc',sn,h,'open',null,null);
 b:=public.hommio_quikr_conversation(9017,'dtc',sn,other,'open',null,null);
 if a->>'state' is distinct from 'open' or b->>'state' is distinct from 'open' then raise exception 'Missing conversation';end if;
 a:=public.hommio_quikr_conversation(9017,'dtc',sn,h,'text',op,'I want to buy it again.');
 if a->>'state' is distinct from 'ready' then raise exception 'Failed accepted original: %',a;end if;
 select * into strict r from hi.receipt where id=(a->>'receiptId')::uuid;
 if r.session_id is null or (select count(*) from hi.receipt_use where receipt_id=r.id and purpose in ('archive','analysis'))<>2 then raise exception 'Missing purpose or conversation';end if;
 if public.hommio_quikr_conversation(9017,'dtc',sn,h,'text',op,'I want to buy it again.') is distinct from a then raise exception 'Unstable retry';end if;
 if public.hommio_quikr_conversation(9017,'dtc',sn,other,'text',op,'I want to buy it again.')->>'state' is distinct from 'conflict' then raise exception 'Other conversation obtained a receipt';end if;
 b:=public.hommio_quikr_conversation(9017,'dtc',sn,other,'text',gen_random_uuid(),'How do I prepare it?');
 select session_id into strict sid from hi.receipt where id=(b->>'receiptId')::uuid;
 if sid is null or sid=r.session_id then raise exception 'Conversations merged';end if;
 perform public.hommio_quikr_conversation(9017,'dtc',sn,h,'close',null,null);
 if public.hommio_quikr_conversation(9017,'dtc',sn,h,'text',gen_random_uuid(),'More')->>'state' is distinct from 'closed' then raise exception 'Ended conversation reused';end if;
 update hi.permission set revoked_at=statement_timestamp() where subject_id=r.primary_subject and purpose='archive';
 b:=public.hommio_quikr_conversation(9017,'dtc',sn,other,'text',gen_random_uuid(),'How do I prepare it?');
 if b->>'state' is distinct from 'observed' or exists(select from hi.utterance_source where receipt_id=(b->>'receiptId')::uuid) or
 (select array_agg(purpose) from hi.receipt_use where receipt_id=(b->>'receiptId')::uuid) is distinct from array['analysis'] then raise exception 'Analysis-only receipt wrong: %',b;end if;
end $$;
do $$declare a jsonb;sn text:=current_setting('hommio.test_sn');begin
 a:=public.hommio_quikr_sessions_by_sn(9017,'dtc',sn);
 if jsonb_array_length(a->'sessions')<>2 or (select sum((x->>'turnCount')::int) from jsonb_array_elements(a->'sessions') x)<>3
 or (select count(*) from jsonb_array_elements(a->'sessions') x where x->>'state'='open')<>1 then raise exception 'Brand readback mismatch: %',a;end if;
 if public.hommio_quikr_sessions_by_sn(9018,'dtc',sn) is not null then raise exception 'Wrong brand';end if;
 if has_function_privilege('anon','public.hommio_quikr_conversation(bigint,text,text,text,text,uuid,text)','execute') then raise exception 'Public function grant';end if;
 raise notice 'PASS separate sessions, separate purposes, analysis-only, exact replay and close';
end $$;
rollback;
