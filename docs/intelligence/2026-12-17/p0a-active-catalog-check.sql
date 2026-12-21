begin;
do $$
declare sc uuid; pid uuid:=gen_random_uuid(); oid uuid; vid uuid; n int;
begin
 select scope_id into strict sc from hi.scope where customer_id=9017 and channel='dtc' and store_ref='hommio-p0a-demo.myshopify.com' and scope_kind='store';
 insert into public.hommio_product(id,customer_id,channel,source_scope_id,external_id,title,status) values(pid,9017,'dtc',sc,'gid://shopify/Product/999000007218','Visible now','active');
 oid:=(hi.refresh_catalog_product(9017,'dtc',sc,pid)->>'object')::uuid;
 select count(*) into n from hi.active_catalog_object where customer_id=9017 and scope_id=sc and id=oid;
 if n<>1 then raise exception 'missing active object'; end if;
 update public.hommio_product set title='Changed' where id=pid;
 if exists(select from hi.active_catalog_object where id=oid) then raise exception 'unprocessed catalog change served'; end if;
 perform hi.refresh_catalog_product(9017,'dtc',sc,pid);
 if not exists(select from hi.active_catalog_object where id=oid) then raise exception 'fresh revision unavailable'; end if;
 update public.hommio_product set status='archived' where id=pid;
 if exists(select from hi.active_catalog_object where id=oid) then raise exception 'archived product remained visible before worker ran'; end if;
 update public.hommio_product set status='active' where id=pid;
 delete from public.hommio_product where id=pid;
 insert into public.hommio_product(id,customer_id,channel,source_scope_id,external_id,title,status) values(pid,9017,'dtc',sc,'gid://shopify/Product/999000007218','Replacement','active');
 vid:=(hi.refresh_catalog_product(9017,'dtc',sc,pid)->>'object')::uuid;
 if vid is null or vid=oid or exists(select from hi.active_catalog_object where id=oid)
 or not exists(select from hi.active_catalog_object where id=vid) then raise exception 'incorrect active selection'; end if;
 raise notice 'PASS active catalog gate, immediate archive, same-row-ID replacement does not revive prior projection';
end $$;
rollback;
