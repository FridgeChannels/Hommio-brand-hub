-- Executed only against the disposable restored catalog. Roll back every change.
begin;
do $$
declare store_a uuid; store_b uuid; gid text:='gid://shopify/Product/999000007214'; a uuid:=gen_random_uuid(); b uuid:=gen_random_uuid();
 obj_a uuid; obj_b uuid; old_key_rejected boolean:=false; old_upsert_failed boolean:=false;
begin
 select scope_id into strict store_a from hi.scope where customer_id=9017 and channel='dtc' and store_ref='hommio-p0a-demo.myshopify.com' and scope_kind='store';
 insert into hi.scope(customer_id,channel,provider,account_ref,store_ref,scope_kind,state)
 values(9017,'dtc','shopify','second-demo-store','second-demo-store.myshopify.com','store','active') returning scope_id into store_b;
 insert into public.hommio_product(id,customer_id,channel,source_scope_id,external_id,title,status) values(a,9017,'dtc',store_a,gid,'Store A','active');
 begin
  insert into public.hommio_product(id,customer_id,channel,source_scope_id,external_id,title,status) values(b,9017,'dtc',store_b,gid,'Store B','active');
 exception when unique_violation then old_key_rejected:=true; end;
 if not old_key_rejected then raise exception 'old acceptance boundary changed'; end if;
 -- Candidate four-column key in the rehearsal only. Existing unscoped rows continue to deduplicate.
 alter table public.hommio_product add unique nulls not distinct(customer_id,channel,source_scope_id,external_id);
 alter table public.hommio_product drop constraint hommio_product_customer_id_channel_external_id_key;
 insert into public.hommio_product(id,customer_id,channel,source_scope_id,external_id,title,status)
 values(b,9017,'dtc',store_b,gid,'Store B','active') on conflict(customer_id,channel,source_scope_id,external_id) do update set title=excluded.title;
 begin
  insert into public.hommio_product(id,customer_id,channel,source_scope_id,external_id,title,status)
  values(b,9017,'dtc',store_b,gid,'Wrong old upsert','active') on conflict(customer_id,channel,external_id) do update set title=excluded.title;
 exception when invalid_column_reference then old_upsert_failed:=true; end;
 if not old_upsert_failed then raise exception 'old writer unexpectedly succeeded'; end if;
 obj_a:=(hi.refresh_catalog_product(9017,'dtc',store_a,a)->>'object')::uuid;
 obj_b:=(hi.refresh_catalog_product(9017,'dtc',store_b,b)->>'object')::uuid;
 if obj_a is null or obj_b is null or obj_a=obj_b or hi.refresh_catalog_product(9017,'dtc',store_a,b)->>'state'<>'unavailable' then raise exception 'ambiguous projection'; end if;
 delete from public.hommio_product where id=a;
 if not exists(select from hi.object where id=obj_a and live_product_id is null and product_detached_at is not null)
 or not exists(select from hi.object where id=obj_b and live_product_id=b and withdrawn_at is null)
 or not exists(select from public.hommio_product where id=b and title='Store B') then raise exception 'cross-store deletion or overwrite'; end if;
 raise notice 'PASS legacy duplicate rejected, four-column write and projections isolated, legacy upsert fails 42P10, deleting store A preserves store B';
end $$;
rollback;
