\set ON_ERROR_STOP on
begin;
do $$
begin
 if public.hommio_shop_order_report(999999,'hommio-p0a-demo.myshopify.com',null)->>'coverage' is distinct from 'unknown' then raise exception 'unauthorized scope'; end if;
end $$;
create temp view basis as select * from hi.shop_order_reporting_basis where customer_id=9017 and store_ref='hommio-p0a-demo.myshopify.com';
create temp table sample as select jsonb_build_object('orderId','74001708','sourceAt',statement_timestamp(),'status','paid','customerId',null,
 'cancelled',true,'lines',null) as p;
select public.hommio_observe_shop_order(9017,store_ref,p) from basis,sample;
do $$ declare b record; result jsonb; paid_known timestamptz;
begin
 select * into strict b from basis;
 select min(r.received_at) into strict paid_known from hi.receipt r join hi.fact f on r.id=f.receipt_id and r.received_at=f.received_at
 where r.customer_id=9017 and r.source_kind='shop_order_state' and r.origin_action_ref='74001706' and f.properties->>'status'='paid';
 result:=public.hommio_shop_order_report(9017,b.store_ref,paid_known);
 if result#>>'{states,paid}' is distinct from '2' or result#>'{states,refunded}' is not null then raise exception 'time travel sees later refund';end if;
 result:=public.hommio_shop_order_report(9017,b.store_ref,null);
 if result->>'observedCancelled' is distinct from '1' or result#>>'{states,paid}' is distinct from '2' then raise exception 'cancellation/financial status conflated';end if;
 if has_function_privilege('anon','public.hommio_observe_shop_order(bigint,text,jsonb)','execute')
 or has_function_privilege('authenticated','public.hommio_shop_order_report(bigint,text,timestamptz)','execute') then raise exception 'direct access';end if;
end $$;
select public.hommio_observe_shop_order(9017,store_ref,p||'{"status":"refunded"}'::jsonb) from basis,sample;
do $$ declare result jsonb;
begin
 select public.hommio_shop_order_report(9017,store_ref,null) into result from basis;
 if result#>>'{states,conflict}' is distinct from '1' or result#>>'{states,paid}' is distinct from '1' then raise exception 'same-time conflict lost';end if;
 if (select public.hommio_observe_shop_order(9017,store_ref,p||'{"email":"fixture"}'::jsonb) from basis,sample)<>'invalid' then raise exception 'unexpected fields preserved';end if;
end $$;
insert into hi.tombstone(customer_id,channel,scope_id,target_digest,purpose,epoch,cut_at,hold_until,reason,request_ref)
select customer_id,channel,scope_id,extensions.digest('shopify/order/74001706','sha256'),'order_reporting',generation,statement_timestamp(),
 statement_timestamp()+interval '30 days','local order removal regression',gen_random_uuid() from basis;
do $$ declare result jsonb; state text;
begin
 select public.hommio_shop_order_report(9017,store_ref,null) into result from basis;
 if result#>'{states,refunded}' is not null then raise exception 'deleted order still counted';end if;
 select public.hommio_observe_shop_order(9017,store_ref,p||'{"orderId":"74001706"}') into state from basis,sample;
 if state<>'unavailable' then raise exception 'deleted order could be ingested again';end if;
end $$;
insert into hi.capability(customer_id,channel,scope_id,connection_id,capability,status,observed_at,valid_until,request_scope,revision)
select customer_id,channel,scope_id,connection_id,'order_reporting_demo','revoked',statement_timestamp(),statement_timestamp()+interval '1 day',array['read_orders'],2 from basis;
do $$ declare result jsonb;
begin
 result:=public.hommio_shop_order_report(9017,'hommio-p0a-demo.myshopify.com',null);
 if result<> '{"coverage":"unknown"}' then raise exception 'withdrawn store still readable';end if;
 if (select public.hommio_observe_shop_order(9017,'hommio-p0a-demo.myshopify.com',p) from sample)<>'unavailable' then raise exception 'withdrawn store still writable';end if;
 raise notice 'PASS history before refund, order counts, independent cancellation, conflict, data minimization, revoked authorization and role isolation';
end $$;
rollback;
