\set ON_ERROR_STOP on
begin;
create temp table sample as
select v.properties-array['connection','capability']||jsonb_build_object('sourceAt',v.occurred_at) as body,a.evidence as amounts
from hi.shop_order_versions(9017,'hommio-p0a-demo.myshopify.com',statement_timestamp(),'74001709') v
join hi.shop_order_amount a on (a.customer_id,a.channel,a.scope_id,a.receipt_id)=(9017,'dtc',v.scope_id,v.receipt_id);
create temp view detail as select public.hommio_order_amount_detail(9017,'hommio-p0a-demo.myshopify.com','74001709') as d;
savepoint original;
select public.hommio_observe_shop_order(9017,'hommio-p0a-demo.myshopify.com',body||jsonb_build_object('amounts',amounts||'{"transactions":null}')) from sample;
do $$ begin if (select d#>>'{successfulRefunds,USD}' from detail) is distinct from '7.25' then raise exception 'missing field incorrectly becomes a conflict';end if;end $$;
select public.hommio_observe_shop_order(9017,'hommio-p0a-demo.myshopify.com',body||jsonb_build_object('amounts',jsonb_set(amounts,'{transactions,0,amount}','"14.30"'))) from sample;
do $$ begin if (select d->'successfulRefunds' from detail) is distinct from 'null'::jsonb or
 (select d#>>'{total,amount}' from detail) is distinct from '35.50' or (select d#>>'{refundLines,0,product}' from detail) is distinct from '90172'
 then raise exception 'conflict not confined to refund amount';end if;end $$;
rollback to original;
-- Attach additional data to a fresh receipt. Earlier reads cannot see subsequently available detail.
create temp table fresh as select body||jsonb_build_object('orderId','74001710','sourceAt',statement_timestamp()) as body,
 jsonb_set(amounts,'{transactions,1,currency}','"CAD"') as amounts from sample;
select public.hommio_observe_shop_order(9017,'hommio-p0a-demo.myshopify.com',body) from fresh;
create temp table cutoff as select clock_timestamp() as t;
select public.hommio_observe_shop_order(9017,'hommio-p0a-demo.myshopify.com',body||jsonb_build_object('amounts',amounts)) from fresh;
do $$ declare d jsonb;
begin
 d:=public.hommio_order_amount_detail(9017,'hommio-p0a-demo.myshopify.com','74001710');
 if d->'successfulRefunds' is distinct from '{"USD":"7.15","CAD":"0.10"}'::jsonb then raise exception 'cross-currency sum';end if;
 select public.hommio_order_amount_detail(9017,'hommio-p0a-demo.myshopify.com','74001710',null,t) into d from cutoff;
 if d->>'amountEvidence' is distinct from 'unknown' then raise exception 'historical result sees later finance';end if;
end $$;
do $$ declare resp jsonb; result text;
begin
 resp:=public.hommio_order_amount_detail(9017,'hommio-p0a-demo.myshopify.com','74001709','90170000-0000-4000-8000-000000008801');
 if resp->>'coverage'<>'unknown' or public.hommio_order_amount_detail(9018,'hommio-p0a-demo.myshopify.com','74001709')->>'coverage'<>'unknown'
 or has_function_privilege('anon','public.hommio_order_amount_detail(bigint,text,text,uuid,timestamptz)','execute')
 or has_table_privilege('authenticated','hi.shop_order_amount','SELECT') then raise exception 'wrong scope';end if;
 select public.hommio_observe_shop_order(9017,'hommio-p0a-demo.myshopify.com',body||jsonb_build_object('amounts',amounts||'{"email":"blocked"}')) into strict result from sample;
 if result<>'invalid' then raise exception 'unexpected fields accepted';end if;
end $$;
rollback;
