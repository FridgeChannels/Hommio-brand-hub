begin;
select set_config('hommio.test_sn',:'card_sn',true);
create temp table test_context as select current_setting('hommio.test_sn') sn,encode(extensions.gen_random_bytes(32),'hex') h,gen_random_uuid() op;
select public.hommio_quikr_conversation(9017,'dtc',sn,h,'open',null,null) from test_context;
select public.hommio_quikr_conversation(9017,'dtc',sn,h,'text',op,'Could you explain the instructions?') from test_context;
create temp view fixture as select t.*,r.id receipt,r.primary_subject card,r.session_id sess,r.scope_id,r.actor_epoch
 from test_context t join hi.receipt r on r.customer_id=9017 and r.channel='dtc' and r.origin_action_ref=t.op::text;
do $$begin if (select count(*) from fixture)<>1 then raise exception 'Missing test receipt';end if;end $$;
savepoint cut;
insert into hi.tombstone(customer_id,channel,scope_id,target_digest,purpose,epoch,cut_at,hold_until,reason,request_ref)
 select 9017,'dtc',scope_id,extensions.digest(sess::text,'sha256'),'analysis',actor_epoch,statement_timestamp(),now()+interval '1 day','engineering-session-stop',gen_random_uuid() from fixture;
do $$declare f record; reply jsonb;begin select * into strict f from fixture;
 reply:=public.hommio_quikr_conversation(9017,'dtc',f.sn,f.h,'text',gen_random_uuid(),'Another question');
 if reply->>'state' is distinct from 'closed' then raise exception 'Stopped session still accepts analysis: %',reply->>'state';end if;
 if exists(select from jsonb_array_elements(public.hommio_quikr_sessions_by_sn(9017,'dtc',f.sn)->'sessions') x where x->>'sessionRef'=f.sess::text) then raise exception 'Stopped session leaked';end if;
end $$;
rollback to cut;
insert into hi.tombstone(customer_id,channel,scope_id,target_digest,purpose,epoch,cut_at,hold_until,reason,request_ref)
 select 9017,'dtc',scope_id,extensions.digest(card::text,'sha256'),'archive',actor_epoch,statement_timestamp(),now()+interval '1 day','engineering-archive-stop',gen_random_uuid() from fixture;
do $$declare f record; a jsonb;begin select * into strict f from fixture;
 a:=public.hommio_quikr_original(9017,'dtc',f.sn,gen_random_uuid(),'text','A new archived question',null,null,null,false);
 if a->>'state' is distinct from 'unavailable' then raise exception 'Original-only path saved after archive stopped';end if;
 a:=public.hommio_quikr_conversation(9017,'dtc',f.sn,f.h,'text',gen_random_uuid(),'A permitted analysis turn');
 if a->>'state' is distinct from 'observed' then raise exception 'Archive cutoff blocked allowed analysis';end if;
end $$;
rollback to cut;
update hi.subject s set expires_at=statement_timestamp() from fixture f where s.id=f.sess and s.customer_id=9017;
do $$declare f record;begin select * into strict f from fixture;
 if public.hommio_quikr_conversation(9017,'dtc',f.sn,f.h,'open',null,null)->>'state' is distinct from 'closed'
 or public.hommio_quikr_conversation(9017,'dtc',f.sn,f.h,'text',gen_random_uuid(),'More')->>'state' is distinct from 'closed' then raise exception 'Expired session reopened';end if;
 if exists(select from hi.subject s where s.id=f.sess and s.expires_at>s.started_at+interval '24 hours') then raise exception 'TTL';end if;
end $$;
rollback;
