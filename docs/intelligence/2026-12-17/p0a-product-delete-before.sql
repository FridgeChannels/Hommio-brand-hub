-- Original restrictive foreign key, before the H05 lifecycle upgrade.
begin;
do $$
declare sc uuid; probe uuid:=gen_random_uuid(); blocked_constraint text;
begin
 select scope_id into strict sc from hi.scope where customer_id=9017 and channel='dtc' and store_ref='hommio-p0a-demo.myshopify.com' and state='active';
 insert into public.hommio_product(id,customer_id,channel,source_scope_id,external_id,title,status) values(probe,9017,'dtc',sc,'gid://shopify/Product/999000001731','Deletion probe','active');
 delete from public.hommio_product where id=probe;
 insert into public.hommio_product(id,customer_id,channel,source_scope_id,external_id,title,status) values(probe,9017,'dtc',sc,'gid://shopify/Product/999000001731','Deletion probe','active');
 perform hi.refresh_catalog_product(9017,'dtc',sc,probe);
 begin
  delete from public.hommio_product where id=probe;
  raise exception 'unexpected hard delete after binding';
 exception when foreign_key_violation then
  get stacked diagnostics blocked_constraint=constraint_name;
  raise notice 'CONFIRMED prior hard delete succeeded; projected product hard delete rejected 23503: %',blocked_constraint;
 end;
end $$;
rollback;
