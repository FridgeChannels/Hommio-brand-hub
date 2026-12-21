-- Explicit identity manifest from p0a-demo-catalog.sql; never generalize it into a production backfill.
begin;
do $$
declare sc uuid; source record; matched int;
begin
 select scope_id into strict sc from hi.scope where customer_id=9017 and channel='dtc' and state='active' and scope_kind='store' and store_ref='hommio-p0a-demo.myshopify.com';
 for source in select * from (values
 ('90170000-0000-4000-8000-000000000001'::uuid,'gid://shopify/Product/90171','vanilla-oat-bites'),
 ('90170000-0000-4000-8000-000000000002'::uuid,'gid://shopify/Product/90172','cocoa-oat-bites')) m(id,external_id,handle)
 loop
  perform 1 from public.hommio_product p where (p.customer_id,p.channel,p.id,p.external_id,p.handle)=(9017,'dtc',source.id,source.external_id,source.handle)
   and (p.source_scope_id is null or p.source_scope_id=sc) and p.url='https://hommio-p0a-demo.myshopify.com/products/'||source.handle for update;
  if not found then raise exception 'QA catalog identity mismatch'; end if;
  update public.hommio_product set source_scope_id=sc where customer_id=9017 and id=source.id and source_scope_id is null;
 end loop;
end $$;
commit;
