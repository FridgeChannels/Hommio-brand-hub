begin;
do $$
declare sc uuid; p uuid:='90170000-0000-4000-8000-000000000001'; unknown_product uuid:=gen_random_uuid(); first_value jsonb; next_value jsonb; v bigint; original_status text;
begin
 select scope_id into strict sc from hi.scope where customer_id=9017 and channel='dtc' and store_ref='hommio-p0a-demo.myshopify.com' and state='active';
 -- Declaring brand and channel without trusted store attribution gives no store object.
 insert into public.hommio_product(id,customer_id,channel,external_id,title,status) values(unknown_product,9017,'dtc',unknown_product::text,'Unscoped fixture','active');
 if hi.refresh_catalog_product(9017,'dtc',sc,unknown_product)->>'state' is distinct from 'unavailable' then raise exception 'accepted unscoped product'; end if;
 first_value:=hi.refresh_catalog_product(9017,'dtc',sc,p);
 if first_value->>'state' is distinct from 'observed' or hi.refresh_catalog_product(9017,'dtc',sc,p) is distinct from first_value then raise exception 'unstable observation'; end if;
 if hi.refresh_catalog_product(9018,'dtc',sc,p)->>'state' is distinct from 'unavailable' or hi.refresh_catalog_product(9017,'dtc',gen_random_uuid(),p)->>'state' is distinct from 'unavailable'
 then raise exception 'wrong owner'; end if;
 v:=(first_value->>'revision')::bigint;
 select status into original_status from public.hommio_product where id=p;
 update public.hommio_product set title=title||' (correction)' where id=p;
 next_value:=hi.refresh_catalog_product(9017,'dtc',sc,p);
 if next_value->>'object'<>first_value->>'object' or (next_value->>'revision')::bigint<>v+1 then raise exception 'lost revision'; end if;
 update public.hommio_product set status='archived' where id=p;
 next_value:=hi.refresh_catalog_product(9017,'dtc',sc,p);
 if next_value->>'state' is distinct from 'withdrawn' or (next_value->>'revision')::bigint<>v+2 then raise exception 'archived still current'; end if;
 update public.hommio_product set status=original_status where id=p;
 next_value:=hi.refresh_catalog_product(9017,'dtc',sc,p);
 if next_value->>'state' is distinct from 'observed' or (next_value->>'revision')::bigint<>v+3 then raise exception 'reactivation missing'; end if;
 if exists(select from hi.offer where customer_id=9017 and object_id=(first_value->>'object')::uuid) then raise exception 'invented offer'; end if;
 raise notice 'PASS identity, unknown store, versioning, archive and restore, no inferred supply';
end $$;
rollback;
