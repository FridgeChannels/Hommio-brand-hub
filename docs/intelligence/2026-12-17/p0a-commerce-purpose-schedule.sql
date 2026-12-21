begin;
do $$
declare sc uuid;
begin
 select scope_id into strict sc from hi.scope where customer_id=9017 and channel='dtc' and scope_kind='store' and store_ref='hommio-p0a-demo.myshopify.com' and state='active';
 perform from public.hommio_card_context('DEMO-P0A-COMMERCE') where customer_id=9017 and channel='dtc';
 if not found then raise exception 'Local commerce fixture required'; end if;
 perform cron.schedule('hommio-p0a-demo-commerce-facts','10 seconds',
   format('select hi.process_commerce_card(9017,%L::uuid,%L,100)',sc,'DEMO-P0A-COMMERCE'));
end $$;
commit;
