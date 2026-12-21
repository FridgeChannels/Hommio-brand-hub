\set ON_ERROR_STOP on
begin;
create temp table origin as select * from hi.shop_order_reporting_basis where customer_id=9017 and store_ref='hommio-p0a-demo.myshopify.com';
create temp table before_report as select public.hommio_shop_order_report(customer_id,store_ref,null) as data from origin;
create temp table replay as select (f.properties-array['connection','capability'])||jsonb_build_object('sourceAt',r.occurred_at) as body
 from hi.receipt r join hi.fact f on (r.customer_id,r.channel,r.scope_id,r.id,r.received_at)=(f.customer_id,f.channel,f.scope_id,f.receipt_id,f.received_at)
 where r.customer_id=9017 and r.source_kind='shop_order_state' and r.origin_action_ref='74001705' order by r.received_at limit 1;
create function pg_temp.cap(state text,rev int,observed timestamptz,valid_until timestamptz) returns void language sql as $$
 insert into hi.capability(customer_id,channel,scope_id,connection_id,capability,status,observed_at,valid_until,request_scope,revision)
 select customer_id,channel,scope_id,connection_id,'order_reporting_demo',state,observed,valid_until,array['read_orders'],rev from origin;
$$;
select pg_temp.cap('ready',2,statement_timestamp(),statement_timestamp()+interval '1 hour');
do $$ declare a jsonb; state text;
begin
 select public.hommio_shop_order_report(customer_id,store_ref,null) into strict a from origin;
 if a is distinct from (select data from before_report) or (a->>'observedOrders')::int<2 then raise exception 'continuous renewal hid verified orders';end if;
 select public.hommio_observe_shop_order(customer_id,store_ref,body) into strict state from origin,replay;
 if state is distinct from 'duplicate' then raise exception 'old delivery after renewal: %',state;end if;
end $$;
savepoint continuous;
-- One newer report has expired while earlier pending/paid statements still have retention time.
update hi.receipt r set expires_at=statement_timestamp()-interval '1 microsecond'
 from hi.fact f where (r.customer_id,r.channel,r.scope_id,r.id,r.received_at)=(f.customer_id,f.channel,f.scope_id,f.receipt_id,f.received_at)
 and r.customer_id=9017 and r.origin_action_ref='74001706' and f.properties->>'status'='refunded';
do $$ begin
 if (select (public.hommio_shop_order_report(customer_id,store_ref,null)->>'observedOrders')::int from origin) is distinct from (select (data->>'observedOrders')::int-1 from before_report)
 then raise exception 'expired latest state fell back to an earlier order status';end if;
end $$;
rollback to continuous;
select pg_temp.cap('ready',3,statement_timestamp(),statement_timestamp()+interval '1 microsecond');
select pg_temp.cap('ready',4,statement_timestamp(),statement_timestamp()+interval '1 hour');
do $$ begin if (select public.hommio_shop_order_report(customer_id,store_ref,null)->>'coverage' from origin)<>'awaiting_observations'
 then raise exception 'historical coverage crossed a lapse';end if;end $$;
rollback to continuous;
select pg_temp.cap('ready',6,statement_timestamp(),statement_timestamp()+interval '1 hour');
do $$ begin if (select public.hommio_shop_order_report(customer_id,store_ref,null)->>'coverage' from origin)<>'awaiting_observations'
 then raise exception 'missing evidence revision';end if;end $$;
rollback to continuous;
select pg_temp.cap('revoked',3,statement_timestamp(),statement_timestamp()+interval '1 hour');
select pg_temp.cap('ready',4,statement_timestamp(),statement_timestamp()+interval '1 hour');
do $$ begin
 if (select public.hommio_shop_order_report(customer_id,store_ref,null)->>'coverage' from origin) is distinct from 'awaiting_observations'
 or (select public.hommio_observe_shop_order(customer_id,store_ref,body) from origin,replay) is distinct from 'outside_window'
 then raise exception 'reapproval resurrected old facts';end if;
end $$;
rollback;
