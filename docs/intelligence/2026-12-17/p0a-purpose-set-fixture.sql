-- One local card with its own service and analysis permissions, both starting at setup.
begin;
set local hommio.engineering_test_sn=:'card_sn';
do $$ declare store uuid; card_id uuid; test_sn constant text:=current_setting('hommio.engineering_test_sn'); use_name text;
begin
 if test_sn !~ '^DEMO-P0A-PURPOSE-[0-9A-Z]{1,16}$' or exists(select from public.hommio_card where sn=test_sn) then raise exception 'Use a new dedicated engineering card';end if;
 select scope_id into strict store from hi.scope where customer_id=9017 and channel='dtc' and state='active' and scope_kind='store' and store_ref='hommio-p0a-demo.myshopify.com';
 if not exists(select from public.hommio_card where customer_id=9017 and sn=test_sn) then
  insert into public.magnet(sn,customer_id,magnet_config_cta_id) values(test_sn,9017,1);
  insert into public.hommio_card(customer_id,sn,magnet_id,box_id)
   select 9017,test_sn,m.id,src.box_id from public.magnet m cross join public.hommio_card src
   where (m.customer_id,m.sn)=(9017,test_sn) and (src.customer_id,src.sn)=(9017,'DEMO-P0A-QA');
 end if;
 insert into public.hommio_card_import(customer_id,box_id,source_ref,serials)
 select customer_id,box_id,'purpose-'||test_sn,array[test_sn] from public.hommio_card where (customer_id,sn)=(9017,test_sn)
 on conflict(customer_id,box_id,source_ref) do nothing;
 if not exists(select from public.hommio_sn_registered where (customer_id,channel,sn)=(9017,'dtc',test_sn)) then raise exception 'card not registered in demo box';end if;
 if not exists(select from hi.subject where (customer_id,channel,scope_id,kind,sn)=(9017,'dtc',store,'card',test_sn)) then
  insert into hi.subject(customer_id,channel,scope_id,kind,sn,opaque_ref,key_version,started_at)
  values(9017,'dtc',store,'card',test_sn,extensions.gen_random_bytes(32),1,statement_timestamp());
 end if;
 select id into strict card_id from hi.subject where (customer_id,channel,scope_id,kind,sn)=(9017,'dtc',store,'card',test_sn) and revoked_at is null;
 insert into hi.route(customer_id,channel,scope_id,sn,slot,version,starts_at) values(9017,'dtc',store,test_sn,'shopping.manual',1,statement_timestamp()),(9017,'dtc',store,test_sn,'recipe.read',1,statement_timestamp()) on conflict do nothing;
 foreach use_name in array array['service','analysis'] loop
  insert into hi.permission(customer_id,channel,scope_id,subject_id,purpose,policy_version,basis_ref,revision,effective_at,available_at,expires_at,state)
  values(9017,'dtc',store,card_id,use_name,'local-list-'||use_name||'-v1',gen_random_uuid(),1,statement_timestamp(),statement_timestamp(),statement_timestamp()+interval '30 days','allow') on conflict do nothing;
 end loop;
end $$;
commit;
