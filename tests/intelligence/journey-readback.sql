-- B02 rollback only. Check the same payloads through the ordinary consent/receipt path.
do $$
declare
 card constant text:='VOL-O156-B02-02AE4F2562D1E88D003BC6C75FA9E9DA';
 store hi.control; row_event record; ack jsonb; ts timestamptz:=statement_timestamp();
 props jsonb; browser_id uuid:=gen_random_uuid(); n integer:=0;
begin
 select * into strict store from hi.control where customer_id=9017 and feature='p0a' and placement='registered_card'
   order by revision desc limit 1;
 insert into hi.control(customer_id,channel,scope_id,placement,feature,mode,revision,limits,approved_by,effective_at)
 values(9017,'dtc',store.scope_id,'registered_card','p0a','observe',store.revision+1,
   '{"environment":"live","enrollment":"registered_store_v1","action_days":365}',store.approved_by,ts-interval '1 minute');
 for row_event in select a.id,substr(a.name,13) as name,a.attributes from sim_access.action a
    join sim_access.visit v on a.visit_id=v.id where v.sn=card and a.name like 'observation.%'
 loop
   props:=row_event.attributes||jsonb_build_object('browser',browser_id);
   ack:=public.hommio_p0a_observe(9017,card,null,'live',row_event.id,row_event.name,ts,props);
   if ack->>'eventId' is distinct from row_event.id::text
     or ack is distinct from public.hommio_p0a_observe(9017,card,null,'live',row_event.id,row_event.name,ts,props)
     or (select count(*) from hi.p0a_readable_action where action_id=row_event.id and properties=props)<>1
     or (select count(distinct simulation) from sim_access.consumer_event where sn=card and id=row_event.id)<>2
   then raise exception 'missing or duplicate event % %',row_event.name,ack;end if;
   n:=n+1;
 end loop;
 if n=0 then raise exception 'B02 observations missing';end if;
end $$;
