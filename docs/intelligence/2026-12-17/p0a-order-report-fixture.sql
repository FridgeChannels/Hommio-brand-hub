-- Local test basis only. Requires the existing registered demo shop.
do $$
declare s hi.scope; c uuid; cap uuid; started timestamptz:=statement_timestamp();
begin
 select * into strict s from hi.scope where customer_id=9017 and channel='dtc' and scope_kind='store' and provider='shopify'
 and store_ref='hommio-p0a-demo.myshopify.com' and state='active';
 insert into hi.connection(customer_id,channel,scope_id,platform,account_ref,secret_locator,generation,api_revision,grants_list,valid_from,expires_at)
 values(9017,'dtc',s.scope_id,'shopify',s.account_ref,'local/order-report-fixture',1,'demo',array['read_orders'],started,started+interval '30 days')
 on conflict do nothing;
 select id into strict c from hi.connection where customer_id=9017 and scope_id=s.scope_id and platform='shopify' and account_ref=s.account_ref and secret_locator='local/order-report-fixture' and generation=1;
 select id into cap from hi.capability where customer_id=9017 and scope_id=s.scope_id and connection_id=c and capability='order_reporting_demo' limit 1;
 if cap is null then
  insert into hi.capability(customer_id,channel,scope_id,connection_id,capability,status,observed_at,valid_until,request_scope,revision,reason)
  values(9017,'dtc',s.scope_id,c,'order_reporting_demo','ready',started,started+interval '30 days',array['read_orders'],1,'Local synthetic brand order-reporting approval');
 end if;
 insert into hi.definition(customer_id,channel,scope_id,domain,namespace,code,version,subject_kind,data_type,allowed_uses,operators,rule_hash,schema_spec,valid_from,description)
 values(9017,'dtc',s.scope_id,'event','shopify.order','order_state',1,'order','object',array['order_reporting'],array[]::text[],
 extensions.digest('shopify-order-state/demo/v1','sha256'),'{"environment":"demo"}',started,'Store order state at source update time, available from receipt time')
 on conflict do nothing;
end $$;
