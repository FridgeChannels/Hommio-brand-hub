-- Synthetic card in the original local demo box. All authorization times start now.
begin;
do $$
declare sc uuid; c uuid; src public.hommio_card; code text; purpose_name text; n text:='DEMO-P0A-COMMERCE';
begin
 select * into strict src from public.hommio_card where customer_id=9017 and sn='DEMO-P0A-QA';
 select scope_id into strict sc from hi.scope where customer_id=9017 and channel='dtc' and scope_kind='store' and store_ref='hommio-p0a-demo.myshopify.com';
 if not exists(select from public.hommio_card where sn=n) then
  insert into public.magnet(sn,customer_id,magnet_config_cta_id) values(n,9017,1);
  insert into public.hommio_card(customer_id,sn,magnet_id,box_id) select 9017,n,id,src.box_id from public.magnet where customer_id=9017 and sn=n;
 end if;
 perform from public.hommio_card_context(n) where customer_id=9017 and channel='dtc';
 if not found then raise exception 'unexpected local acceptance card'; end if;
 if not exists(select from hi.subject where customer_id=9017 and channel='dtc' and scope_id=sc and kind='card' and sn=n) then
  insert into hi.subject(customer_id,channel,scope_id,kind,sn,opaque_ref,key_version,started_at)
    values(9017,'dtc',sc,'card',n,extensions.gen_random_bytes(32),1,statement_timestamp());
 end if;
 select id into strict c from hi.subject where customer_id=9017 and channel='dtc' and scope_id=sc and kind='card' and sn=n and revoked_at is null;
 insert into hi.route(customer_id,channel,scope_id,sn,slot,version,starts_at) values(9017,'dtc',sc,n,'commerce.catalog',1,statement_timestamp()) on conflict do nothing;
 foreach purpose_name in array array['service','analysis'] loop
  insert into hi.permission(customer_id,channel,scope_id,subject_id,purpose,policy_version,basis_ref,revision,effective_at,available_at,expires_at,state)
  values(9017,'dtc',sc,c,purpose_name,'local-commerce-'||purpose_name||'-v1',gen_random_uuid(),1,statement_timestamp(),statement_timestamp(),statement_timestamp()+interval '30 days','allow')
  on conflict do nothing;
 end loop;
 foreach code in array array['product_impression','recommendation_click','cart_add','cart_remove','cart_quantity_change','purchase_cta_click'] loop
  insert into hi.definition(customer_id,channel,scope_id,domain,namespace,code,version,subject_kind,data_type,allowed_uses,operators,rule_hash,schema_spec,valid_from,description)
  values(9017,'dtc',sc,'event','commerce',code,1,'card','object',array['service','analysis'],'{}',
   extensions.digest('commerce-card-v1/'||code,'sha256'),
   '{"servicePolicy":"local-commerce-service-v1","analysisPolicy":"local-commerce-analysis-v1","source":"registered_card","environment":"demo"}',
   statement_timestamp(),'First-party scoped card product action; local synthetic use only') on conflict do nothing;
 end loop;
end $$;
commit;
