begin;
do $$
declare sc uuid; pid uuid:=gen_random_uuid(); root_id uuid; variant uuid; old_variant uuid; label text; i int;
begin
 select scope_id into strict sc from hi.scope where customer_id=9017 and store_ref='hommio-p0a-demo.myshopify.com' and scope_kind='store' and channel='dtc';
 for i in 1..2 loop
  insert into public.hommio_product(id,customer_id,channel,source_scope_id,external_id,title,status)
   values(pid,9017,'dtc',sc,'gid://shopify/Product/999000007216','Variant fixture','active');
  root_id:=(hi.refresh_catalog_product(9017,'dtc',sc,pid)->>'object')::uuid;
  insert into hi.object(customer_id,channel,scope_id,kind,origin_ref,parent_id,product_id,product_store_id,revision,source_digest)
   values(9017,'dtc',sc,'variant','shopify/gid://shopify/ProductVariant/999000007216',root_id,pid,sc,1,extensions.digest('fixture','sha256')) returning id into variant;
  insert into hi.variant(customer_id,channel,scope_id,object_id,variant_ref,sku,options_map,revision,changed_at,product_id)
   values(9017,'dtc',sc,variant,'gid://shopify/ProductVariant/999000007216','00127','{"flavor":"vanilla"}',1,clock_timestamp(),pid);
  if i=1 then old_variant:=variant; delete from public.hommio_product where id=pid; end if;
 end loop;
 if old_variant=variant or (select count(*) from hi.variant where product_id=pid)<>2 then raise exception 'lost variant history'; end if;
 begin
  update hi.variant set sku='mutated' where object_id=old_variant;
  raise exception 'detached variant changed';
 exception when check_violation then null; end;
 raise notice 'PASS same external variant and leading-zero SKU on new product incarnation; original variant immutable';
end $$;
rollback;
