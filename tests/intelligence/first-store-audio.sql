-- Only for the h02t local fixture. The enclosing runner always rolls back.
do $$ begin
 if not exists(select from public.hommio_card_context('DEMO-P0A-COMMERCE') where customer_id=9017) then raise exception 'Local fixture missing';end if;
end $$;
insert into hi.scope(customer_id,channel,provider,account_ref,store_ref,scope_kind,state)
values(9017,'dtc','shopify','release-audio-test','audio-release.invalid','store','active') returning scope_id as sc \gset
select set_config('hommio.audio_test_scope',:'sc',true);
insert into hi.control(customer_id,channel,scope_id,placement,feature,mode,revision,limits,approved_by,effective_at)
values(9017,'dtc',:'sc','registered_card','p0a','observe',1,'{"environment":"live"}',gen_random_uuid(),now());
insert into hi.subject(customer_id,channel,scope_id,kind,sn,opaque_ref,key_version,started_at)
values(9017,'dtc',:'sc','card','DEMO-P0A-COMMERCE',extensions.digest('synthetic audio','sha256'),1,now()) returning id as sub \gset
insert into hi.route(customer_id,channel,scope_id,sn,slot,version,starts_at)
select 9017,'dtc',:'sc','DEMO-P0A-COMMERCE',slot,1,now() from unnest(array['p0a.collect','quikr.turn']) slot;
insert into hi.permission(customer_id,channel,scope_id,subject_id,purpose,policy_version,basis_ref,revision,effective_at,available_at,expires_at,state)
select 9017,'dtc',:'sc',:'sub',p,'p0a-quikr-'||p||'-v1',gen_random_uuid(),1,now(),now(),now()+interval '1 day','allow' from unnest(array['analysis','archive']) p;
select vault.create_secret(encode(extensions.gen_random_bytes(32),'hex'),'p0a-quikr-'||:'sc'||'-v1') is not null;
select hi.install_first_store_intent(9017,:'sc');
select public.hommio_first_quikr_conversation(9017,'dtc','DEMO-P0A-COMMERCE',repeat('2',64),'open',null,null);
do $test$
declare t uuid:=gen_random_uuid();sn text:='DEMO-P0A-COMMERCE'; k bigint:=9017;h text:=repeat('2',64);sha text:=repeat('1',64);
 a jsonb;b jsonb;rec uuid;
begin
 a:=public.hommio_first_quikr_audio(k,'dtc',sn,t,sha,20,'audio/webm',h,false);
 if a->>'state' is distinct from 'pending' then raise exception 'Reservation %',a;end if;
 rec:=(a->>'receiptId')::uuid;
 if public.hommio_first_quikr_final(k,'dtc',sn,t,h,'Find my coupons')->>'state' is distinct from 'unavailable' then raise exception 'Unconfirmed audio accepted';end if;
 -- Simulate storage metadata; the HTTP upload and byte readback have their own browser acceptance.
 insert into storage.objects(bucket_id,name,metadata,version) values('hommio-quikr-originals',a->>'objectKey','{"size":20}',gen_random_uuid()::text);
 if public.hommio_first_quikr_audio(k,'dtc',sn,t,sha,20,'audio/webm',h,true)->>'state' is distinct from 'ready' then raise exception 'Confirmation failed';end if;
 if public.hommio_first_quikr_final(k,'dtc',sn,t,repeat('3',64),'Find my coupons')->>'state' is distinct from 'unavailable' then raise exception 'Wrong session';end if;
 a:=public.hommio_first_quikr_final(k,'dtc',sn,t,h,'Find my coupons');
 b:=public.hommio_first_quikr_final(k,'dtc',sn,t,h,'Find my coupons');
 if a is distinct from '{"state":"ready"}'::jsonb or a is distinct from b then raise exception 'Final or replay failed % %',a,b;end if;
 if public.hommio_first_quikr_final(k,'dtc',sn,t,h,'changed')->>'state' is distinct from 'conflict' then raise exception 'Overwrite accepted';end if;
 perform hi.publish_first_quikr_needs(25);
 if (select count(*) from hi.utterance_transcript where receipt_id=rec)<>1 or
 (select payload->>'intent' from hi.interpretation where receipt_id=rec) is distinct from 'view_wallet' then raise exception 'Missing transcript or independent intent';end if;
end $test$;
