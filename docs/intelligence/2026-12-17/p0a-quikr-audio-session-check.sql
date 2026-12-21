begin;
select set_config('test.card',:'card',true);
do $$
declare
 k constant bigint:=9017; card text:=current_setting('test.card'); h text:=repeat('a',64); h2 text:=repeat('b',64);
 t uuid:=gen_random_uuid(); other uuid:=gen_random_uuid(); result jsonb; rid uuid; first_session uuid; stored hi.receipt; old_rid uuid;
begin
 if public.hommio_quikr_conversation(k,'dtc',card,h,'open',null,null)->>'state'<>'open' then raise exception 'Open first conversation';end if;
 if public.hommio_quikr_conversation(k,'dtc',card,h2,'open',null,null)->>'state'<>'open' then raise exception 'Open second conversation';end if;
 result:=public.hommio_quikr_audio_start(k,'dtc',card,t,repeat('1',64),36,'audio/webm',h);
 if result->>'state' is distinct from 'pending' then raise exception 'Missing first audio receipt';end if;
 rid:=(result->>'receiptId')::uuid;
 select * into strict stored from hi.receipt where id=rid;
 first_session:=stored.session_id;
 perform set_config('test.pending_session',first_session::text,true);
 if first_session is null or (select count(*) from hi.receipt_use where receipt_id=rid and purpose in ('archive','analysis'))<>2 then raise exception 'Missing session or independent purposes';end if;
 if exists(select from jsonb_array_elements(public.hommio_quikr_sessions_by_sn(k,'dtc',card)->'sessions') session
   where session->>'sessionRef'=first_session::text) then raise exception 'Unconfirmed audio counted as a submitted turn'; end if;
 result:=public.hommio_quikr_audio_start(k,'dtc',card,t,repeat('1',64),36,'audio/webm',h2);
 if result->>'state' is distinct from 'unavailable' then raise exception 'Wrong conversation replay accepted';end if;
 result:=public.hommio_quikr_audio_start(k,'dtc',card,t,repeat('1',64),36,'audio/webm',h);
 if (result->>'receiptId')::uuid is distinct from rid or not exists(select from hi.receipt where id=rid and session_id=first_session) then raise exception 'Replay moved audio to another conversation';end if;
 result:=public.hommio_quikr_audio_start(k,'dtc',card,t,repeat('2',64),36,'audio/webm',h);
 if result->>'state' is distinct from 'conflict' then raise exception 'Changed bytes accepted';end if;
 result:=public.hommio_quikr_original(k,'dtc',card,other,'audio',null,repeat('1',64),36,'audio/webm',false);
 old_rid:=(result->>'receiptId')::uuid;
 perform public.hommio_quikr_audio_start(k,'dtc',card,other,repeat('1',64),36,'audio/webm',h);
 if exists(select from hi.receipt_use where receipt_id=old_rid and purpose='analysis') then raise exception 'Retroactive analysis';end if;
 perform public.hommio_quikr_conversation(k,'dtc',card,h,'close',null,null);
 result:=public.hommio_quikr_audio_start(k,'dtc',card,gen_random_uuid(),repeat('3',64),36,'audio/webm',h);
 if result->>'state' is distinct from 'pending' or exists(select from hi.receipt where id=(result->>'receiptId')::uuid and session_id is not null)
 then raise exception 'Archive after closed session';end if;
end $$;
do $$begin
 if exists(select from jsonb_array_elements(public.hommio_quikr_sessions_by_sn(9017,'dtc',current_setting('test.card'))->'sessions') s
 where s->>'sessionRef'=current_setting('test.pending_session')) then raise exception 'Unconfirmed audio counted as a submitted turn';end if;
end $$;
rollback;
