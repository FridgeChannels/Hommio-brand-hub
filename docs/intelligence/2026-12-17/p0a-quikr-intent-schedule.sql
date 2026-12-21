begin;
do $$begin
 if not exists(select from hi.scope where customer_id=9017 and channel='dtc' and store_ref='hommio-p0a-demo.myshopify.com' and state='active') then raise exception 'Missing pilot store';end if;
 perform cron.schedule('hommio-p0a-demo-quikr-needs','5 seconds','select hi.publish_quikr_needs(25)');
end $$;
commit;
