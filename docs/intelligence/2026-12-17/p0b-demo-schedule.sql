-- Installed only by the local drill. Scoped to the registered demo store.
begin;
create or replace function hi.refresh_demo_card_groups() returns integer language plpgsql set search_path='' as $$
declare g record; n integer:=0;
begin
 for g in select distinct on(v.group_id) v.customer_id,v.scope_id,v.group_id,v.version
 from hi.card_group_version v join hi.scope s using(customer_id,channel,scope_id)
 where (s.customer_id,s.channel,s.store_ref,s.state)=(9017,'dtc','hommio-p0a-demo.myshopify.com','active')
 order by v.group_id,v.version desc loop
 begin
 perform public.hommio_card_groups(g.customer_id,g.scope_id,'refresh',g.group_id,g.version,null,null);n:=n+1;
 exception when serialization_failure then null; -- Newer version is picked up next pass.
 end;
 end loop;
 return n;
end $$;
revoke all on function hi.refresh_demo_card_groups() from public,anon,authenticated,service_role;
select cron.schedule('hommio-p0b-demo-card-groups','*/5 * * * *','select hi.refresh_demo_card_groups()');
commit;
