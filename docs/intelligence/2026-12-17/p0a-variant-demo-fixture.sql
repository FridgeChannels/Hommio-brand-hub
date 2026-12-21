-- Explicitly synthetic provider-shaped catalog data. No provider call and no inferred inventory.
begin;
do $$
declare sc uuid; item record; r jsonb;
begin
 select scope_id into strict sc from hi.scope where customer_id=9017 and channel='dtc' and scope_kind='store' and store_ref='hommio-p0a-demo.myshopify.com' and state='active';
 for item in select * from (values
 ('90170000-0000-4000-8000-000000000001'::uuid,'gid://shopify/ProductVariant/90171001','00017','Vanilla'),
 ('90170000-0000-4000-8000-000000000002'::uuid,'gid://shopify/ProductVariant/90172001','00019','Cocoa')
 ) sample(product,ref,sku,flavor) loop
  r:=hi.observe_catalog_variant(9017,sc,item.product,item.ref,1,'2026-12-17 10:00:00+00',item.sku,
   jsonb_build_object('Flavor',item.flavor,'Size','Single pack'),'active');
  if r->>'state' is distinct from 'observed' then raise exception 'QA variant manifest mismatch: %',r; end if;
 end loop;
end $$;
commit;
