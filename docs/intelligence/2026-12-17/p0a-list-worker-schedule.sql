-- Install only in the local h02t-handson pilot.
begin;
do $$
begin
 if not exists(select from hi.scope where customer_id=9017 and store_ref='hommio-p0a-demo.myshopify.com' and state='active') then
  raise exception 'Local pilot store absent'; end if;
 perform cron.schedule('hommio-p0a-demo-list-count','5 seconds','select hi.process_list_count_queue()');
end $$;
commit;
