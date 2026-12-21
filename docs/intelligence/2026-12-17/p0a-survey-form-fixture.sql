-- Private engineering card. Keep SHARED-LOCAL and the owner's trial card intact.
begin;
do $$ declare test_sn constant text:='DEMO-P0A-SURVEY';
begin
 if not exists(select from public.hommio_card where customer_id=9017 and sn=test_sn) then
  insert into public.magnet(sn,customer_id,magnet_config_cta_id) values(test_sn,9017,1);
  insert into public.hommio_card(customer_id,sn,magnet_id,box_id)
   select 9017,test_sn,m.id,src.box_id from public.magnet m cross join public.hommio_card src
   where (m.customer_id,m.sn)=(9017,test_sn) and (src.customer_id,src.sn)=(9017,'DEMO-P0A-QA');
 end if;
 insert into public.hommio_card_import(customer_id,box_id,source_ref,serials)
 select customer_id,box_id,'h06b-survey-local-v1',array[test_sn] from public.hommio_card where (customer_id,sn)=(9017,test_sn)
 on conflict(customer_id,box_id,source_ref) do nothing;
 if not exists(select from public.hommio_sn_registered where (customer_id,channel,sn)=(9017,'dtc',test_sn)) then raise exception 'card not registered';end if;
end $$;
commit;
