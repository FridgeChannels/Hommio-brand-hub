-- Local engineering card only. Use the registered demo manifest and existing shopping card scope.
begin;
do $$
declare sc uuid;
begin
 select s.scope_id into strict sc from hi.subject s join hi.scope k using(customer_id,channel,scope_id)
 where s.customer_id=9017 and s.channel='dtc' and s.kind='card' and s.sn='DEMO-P0A-QA' and s.revoked_at is null
 and k.store_ref='hommio-p0a-demo.myshopify.com' and k.state='active' and k.scope_kind='store'
 and exists(select from public.hommio_card_context('DEMO-P0A-QA') c where c.customer_id=9017 and c.channel='dtc');
 if not exists(select from hi.route where customer_id=9017 and channel='dtc' and sn='DEMO-P0A-QA' and slot='commerce.catalog') then
   insert into hi.route(customer_id,channel,scope_id,sn,slot,version,starts_at)
   values(9017,'dtc',sc,'DEMO-P0A-QA','commerce.catalog',1,statement_timestamp());
 end if;
 if not exists(select from public.hommio_card_catalog_products(9017,'DEMO-P0A-QA',
     array['90170000-0000-4000-8000-000000000001'::uuid]) where store->>'basis'='card_route' and store->>'store_scope_id'=sc::text)
 then raise exception 'unexpected engineering card route'; end if;
end $$;
commit;
