begin;
select hi.refresh_catalog_product(p.customer_id,p.channel,p.source_scope_id,p.id) from public.hommio_product p
 where p.customer_id=9017 and p.channel='dtc' and p.id in ('90170000-0000-4000-8000-000000000001','90170000-0000-4000-8000-000000000002');
commit;
