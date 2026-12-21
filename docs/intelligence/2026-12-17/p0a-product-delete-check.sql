begin;
do $$
declare sc uuid; probe uuid:=gen_random_uuid(); ref text:='gid://shopify/Product/999000007215'; old_object uuid; new_object uuid; x jsonb;
begin
 select scope_id into strict sc from hi.scope where customer_id=9017 and channel='dtc' and scope_kind='store' and store_ref='hommio-p0a-demo.myshopify.com';
 insert into public.hommio_product(id,customer_id,channel,source_scope_id,external_id,title,status)
 values(probe,9017,'dtc',sc,ref,'Before removal','active');
 x:=hi.refresh_catalog_product(9017,'dtc',sc,probe); old_object:=(x->>'object')::uuid;
 if old_object is null then raise exception 'missing initial object'; end if;
 delete from public.hommio_product where id=probe;
 if hi.refresh_catalog_product(9017,'dtc',sc,probe)->>'state' is distinct from 'unavailable' then raise exception 'missing product resolved'; end if;
 if not exists(select from hi.object where id=old_object and product_id=probe and withdrawn_at is not null)
 or not exists(select from hi.object_revision where object_id=old_object and revision=1 and published_fields->>'title'='Before removal')
 then raise exception 'old identity or history lost'; end if;
 insert into public.hommio_product(id,customer_id,channel,source_scope_id,external_id,title,status)
 values(probe,9017,'dtc',sc,ref,'Returned item','active');
 x:=hi.refresh_catalog_product(9017,'dtc',sc,probe); new_object:=(x->>'object')::uuid;
 if new_object is null or new_object=old_object or (x->>'revision')::int<>1 then raise exception 'old incarnation reused'; end if;
 if (select count(*) from hi.object where customer_id=9017 and product_id=probe and withdrawn_at is null)<>1 then raise exception 'not exactly one active identity'; end if;
 begin
  update hi.object set withdrawn_at=null where id=old_object;
  raise exception 'detached product made current';
 exception when check_violation then null; end;
 if hi.refresh_catalog_product(9017,'dtc',gen_random_uuid(),probe)->>'state' is distinct from 'unavailable' then raise exception 'cross-store read'; end if;
 raise notice 'PASS physical delete, immutable history, same UUID and external id reused safely, wrong store, detached record stays withdrawn';
end $$;
rollback;

-- Original service role can delete catalog rows and has no direct UPDATE grant on hi.object.
begin;
create temp table lifetime_role_probe(id uuid primary key);
grant select on lifetime_role_probe to service_role;
insert into lifetime_role_probe values(gen_random_uuid());
insert into public.hommio_product(id,customer_id,channel,source_scope_id,external_id,title,status)
select t.id,9017,'dtc',s.scope_id,'gid://shopify/Product/999000007217','Role probe','active'
from lifetime_role_probe t join hi.scope s on s.customer_id=9017 and s.channel='dtc' and s.scope_kind='store' and s.store_ref='hommio-p0a-demo.myshopify.com';
select hi.refresh_catalog_product(customer_id,channel,source_scope_id,id) from public.hommio_product join lifetime_role_probe using(id);
set local role service_role;
delete from public.hommio_product where customer_id=9017 and id=(select id from lifetime_role_probe);
reset role;
do $$
begin
 if exists(select from public.hommio_product join lifetime_role_probe using(id)) or not exists(select from hi.object o join lifetime_role_probe t on t.id=o.product_id
 where o.live_product_id is null and o.product_detached_at is not null) then raise exception 'service role detach failed'; end if;
 raise notice 'PASS original service-role delete; no application grant to hi.object';
end $$;
rollback;
