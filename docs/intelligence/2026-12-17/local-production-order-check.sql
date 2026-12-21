-- Synthetic fixture only. Run through verify-local-production-parity.py.
begin;
set local statement_timeout='5s';
insert into auth.users(id) values ('82789100-0000-4000-8000-000000000001'),('82789100-0000-4000-8000-000000000002');
insert into public.shop_order(order_number,user_id,status,contact_email,shipping_address,subtotal,total,payment_status,updated_at)
  values ('PARITY-OWNER-A','82789100-0000-4000-8000-000000000001','awaiting_shipment','','{}',100,100,'paid','2000-01-01'),
         ('PARITY-OWNER-B','82789100-0000-4000-8000-000000000002','awaiting_shipment','','{}',100,100,'paid','2000-01-01');
update public.shop_order set status='in_transit' where order_number='PARITY-OWNER-A';
select 'order timestamp updated', (updated_at=now()) from public.shop_order where order_number='PARITY-OWNER-A';
insert into public.payment(shop_order_id,amount,payment_no,payment_method)
select id,100,'PARITY-PAYMENT-A','local' from public.shop_order where order_number='PARITY-OWNER-A';
do $$ begin
  begin
    delete from public.shop_order where order_number='PARITY-OWNER-A';
    raise exception 'expected reference to protect order';
  exception when foreign_key_violation then
    if not exists(select from public.payment p join public.shop_order o on o.id=p.shop_order_id where o.order_number='PARITY-OWNER-A')
      then raise exception 'missing payment'; end if;
  end;
end $$;
select 'payment references original order', count(*) from public.payment p join public.shop_order o on o.id=p.shop_order_id where o.order_number='PARITY-OWNER-A';
set local role authenticated;
set local request.jwt.claim.sub='82789100-0000-4000-8000-000000000001';
select 'account A reads its order',string_agg(order_number,',') from public.shop_order where order_number in ('PARITY-OWNER-A','PARITY-OWNER-B');
set local request.jwt.claim.sub='82789100-0000-4000-8000-000000000002';
select 'account B reads its order',string_agg(order_number,',') from public.shop_order where order_number in ('PARITY-OWNER-A','PARITY-OWNER-B');
rollback;
