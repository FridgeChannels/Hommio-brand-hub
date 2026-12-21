-- Run in a rollback transaction in the test fixture.
do $$
declare k public.hommio_card; a uuid; b uuid; act uuid:=gen_random_uuid(); post uuid:=gen_random_uuid();
 t timestamptz:='2026-03-15 08:30:00-04'; result jsonb; id_pair jsonb;
begin
 select * into strict k from public.hommio_card limit 1;
 update sim_access.control set enabled=true;
 a:=(public.hommio_sim_enter(k.sn,'qa-a',t,gen_random_uuid())->>'token')::uuid;
 b:=(public.hommio_sim_enter(k.sn,'qa-b',t,gen_random_uuid())->>'token')::uuid;
 id_pair:=jsonb_build_object('surface','home','visit',gen_random_uuid(),'ref',post,'placement','product_list');
 perform sim_access.record_action(k.sn,a,act,10,'events.recommendation_click',jsonb_build_object('product_id',post),now());
 result:=sim_access.record_action(k.sn,a,act,12,'observation.recommendation_click',id_pair,now());
 if result->>'eventId' is distinct from act::text then raise exception 'receipt';end if;
 perform sim_access.record_action(k.sn,a,act,65,'observation.recommendation_click',id_pair,now());
 if (select count(*) from sim_access.consumer_event where mode='simulation' and id=act)<>1 or not exists(
   select from sim_access.consumer_event where id=act and name='recommendation_click' and device_id='qa-a'
    and sn=k.sn and occurred_at=t+interval '12 milliseconds' and properties->>'ref'=post::text and properties->>'browser'='qa-a') then raise exception 'event parity';end if;
 begin
  perform sim_access.record_action(k.sn,a,gen_random_uuid(),0,'observation.fake_paid',id_pair,now());
  raise exception 'unknown event accepted';
 exception when invalid_parameter_value then null;end;
 perform sim_access.apply_action(k.sn,a,gen_random_uuid(),0,'community.save',jsonb_build_object('postId',post,'saved',true),now());
 if not (sim_access.read_state(k.sn,b)->'saved' ? post::text) then raise exception 'missing household bookmark';end if;
 update sim_access.control set enabled=false;
 if sim_access.read_state(k.sn,b) is not null or sim_access.record_action(k.sn,a,gen_random_uuid(),0,'events.open_card','{}',now()) is not null then raise exception 'closed visit accepted';end if;
 update sim_access.control set enabled=true;
 if sim_access.read_state(k.sn,b) is not null then raise exception 'stale visit reused'; end if;
 if has_table_privilege('anon','sim_access.consumer_event','select') then raise exception 'private view exposed'; end if;
end $$;

-- Exercise the real open-card RPC only in this test database rollback.
do $$
declare k public.hommio_card; access_token uuid; sim_id uuid:=gen_random_uuid(); ordinary_id uuid:=gen_random_uuid();
begin
 select * into strict k from public.hommio_card limit 1;
 update sim_access.control set enabled=true;
 access_token:=(public.hommio_sim_enter(k.sn,'pair-device',now(),gen_random_uuid())->>'token')::uuid;
 perform sim_access.record_action(k.sn,access_token,sim_id,0,'events.open_card','{"source":"registered_card"}',now());
 update sim_access.control set enabled=false;
 perform public.hommio_record_card_open(k.customer_id,k.sn,ordinary_id);
 perform public.hommio_record_card_open(k.customer_id,k.sn,ordinary_id);
 if (select count(*) from sim_access.consumer_event where id in (sim_id,ordinary_id))<>2 or
    not exists(select from sim_access.consumer_event a join sim_access.consumer_event b
      using (customer_id,sn,name,properties)
      where a.mode='live' and b.mode='simulation' and a.id=ordinary_id and b.id=sim_id
      and b.device_id='pair-device' and a.name='open_card') then
   raise exception 'Normal and simulated open-card contract mismatch';
 end if;
end $$;

do $$
declare k public.hommio_card; t uuid; s uuid:=gen_random_uuid(); a uuid:=gen_random_uuid(); q jsonb;
begin
 select * into strict k from public.hommio_card limit 1;
 update sim_access.control set enabled=true;
 t:=(public.hommio_sim_enter(k.sn,'source-device',now(),gen_random_uuid())->>'token')::uuid;
 perform sim_access.record_action(k.sn,t,s,0,'events.quikr_search','{"query":"test search","result_ids":["shortcut:products"]}',now());
 q:=jsonb_build_object('source','registered_card','search_id',s,'candidate_id','shortcut:products');
 perform sim_access.record_action(k.sn,t,a,5,'events.quikr_open',q,now());
 perform sim_access.record_action(k.sn,t,a,6,'events.quikr_open',q,now());
 if not exists(select from sim_access.consumer_event where id=a and properties->>'query'='test search') then
   raise exception 'Missing Quikr search provenance';end if;
 perform sim_access.record_action(k.sn,t,gen_random_uuid(),7,'events.quikr_open',
   jsonb_build_object('entry','expanded_catalog','parent_search_id',s,'candidate_id',gen_random_uuid()),now());
 begin
   perform sim_access.record_action(k.sn,t,gen_random_uuid(),8,'events.quikr_open',q||'{"candidate_id":"unrelated"}',now());
   raise exception 'Unrelated Quikr candidate accepted';
 exception when invalid_parameter_value then null;end;
end $$;
