\set ON_ERROR_STOP on
begin;
set local statement_timeout='45s';
create temp table inserted_receipts on commit drop as
with added as (
 insert into hi.receipt(customer_id,channel,scope_id,source_kind,source_key,source_revision,occurred_at,received_at,schema_version,
  environment,digest,actor_epoch,purpose,expires_at,producer_kind,origin_action_ref,origin_system)
 select b.customer_id,'dtc',b.scope_id,'shop_order_state','local-load/'||n,1,statement_timestamp(),statement_timestamp(),1,'demo',
  extensions.digest(n::text,'sha256'),b.generation,'order_reporting',b.ends_at,'external',(10000000+n)::text,'shopify'
 from hi.shop_order_reporting_basis b cross join generate_series(1,5000) n where b.customer_id=9017 and b.store_ref='hommio-p0a-demo.myshopify.com'
 returning customer_id,channel,scope_id,id,received_at,origin_action_ref
) select * from added;
insert into hi.fact(customer_id,channel,scope_id,receipt_id,received_at,event_name,definition_id,source_code,properties,validity)
select r.customer_id,r.channel,r.scope_id,r.id,r.received_at,'order_state',b.definition_id,'shopify_order_webhook',
 jsonb_build_object('orderId',r.origin_action_ref,'customerId',r.origin_action_ref,'status','paid','cancelled',false,
 'connection',b.connection_id,'capability',b.capability_id),'eligible' from inserted_receipts r join hi.shop_order_reporting_basis b using(customer_id,channel,scope_id);
do $$ declare result jsonb;
begin
 if (select count(*) from inserted_receipts)<>5000 then raise exception 'load not exercised';end if;
 result:=public.hommio_person_order_report(9017,'hommio-p0a-demo.myshopify.com','90170000-0000-4000-8000-000000008801',null);
 if result->>'observedOrders' is distinct from '1' then raise exception 'unrelated orders entered person calculation';end if;
end $$;
explain(analyze,summary,timing off)
 select public.hommio_person_order_report(9017,'hommio-p0a-demo.myshopify.com','90170000-0000-4000-8000-000000008801',null);
rollback;
