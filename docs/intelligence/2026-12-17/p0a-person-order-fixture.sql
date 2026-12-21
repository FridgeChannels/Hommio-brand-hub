-- Synthetic pre-existing shop account, confirmed for local QA now; authorizes only this store's observed history.
do $$
declare b hi.shop_order_reporting_basis; p uuid:='90170000-0000-4000-8000-000000008801';
 i uuid:='90170000-0000-4000-8000-000000008802'; perm uuid:='90170000-0000-4000-8000-000000008803'; noted timestamptz:=statement_timestamp();
begin
 select * into strict b from hi.shop_order_reporting_basis where customer_id=9017 and store_ref='hommio-p0a-demo.myshopify.com';
 if not exists(select from hi.capability where customer_id=9017 and channel='dtc' and scope_id=b.scope_id and connection_id=b.connection_id
  and capability='order_profile_demo') then
  insert into hi.capability(customer_id,channel,scope_id,connection_id,capability,status,observed_at,valid_until,request_scope,revision,reason)
  values(9017,'dtc',b.scope_id,b.connection_id,'order_profile_demo','ready',noted,noted+interval '30 days',array['read_orders'],1,
   'Local synthetic brand permits use of observed orders within explicit individual authorization');
 end if;
 insert into hi.subject(customer_id,channel,scope_id,id,kind,opaque_ref,key_version,started_at)
 values(9017,'dtc',b.scope_id,p,'person',extensions.gen_random_bytes(32),1,noted) on conflict do nothing;
 insert into hi.external_identity(customer_id,channel,scope_id,id,person_id,connection_id,provider,account_ref,id_namespace,key_version,
 key_digest,remote_ref_locator,proof_ref,verified_at,available_at,valid_from,revision)
 values(9017,'dtc',b.scope_id,i,p,b.connection_id,'shopify',b.account_ref,'customer',1,extensions.gen_random_bytes(32),
 'gid://shopify/Customer/8809017',gen_random_uuid(),noted,noted,b.starts_at,1) on conflict do nothing;
 insert into hi.permission(customer_id,channel,scope_id,id,subject_id,purpose,policy_version,basis_ref,revision,effective_at,available_at,
 expires_at,state,history_from,history_until)
 values(9017,'dtc',b.scope_id,perm,p,'order_profile','demo-order-profile-v1',gen_random_uuid(),1,noted,noted,
 noted+interval '30 days','allow',b.starts_at,noted) on conflict do nothing;
end $$;
