-- Run only in the disposable catalog restoration, never in the serving database.
begin;
do $$ begin
 if current_database() !~ '^p0a_catalog_[0-9a-f]{12}$' then raise exception 'requires catalog rehearsal'; end if;
end $$;
-- Old single-store business data while both conflict targets are present.
insert into public.customer(id) values(98040);
insert into public.customer_shopify_config(customer_id,shop_domain,status,updated_at)
values(98040,'old-only.myshopify.com','active','2025-01-01 UTC');
insert into public.hommio_shopify_catalog_sync(customer_id,shop_domain,run_id,lease_until)
values(98040,'old-only.myshopify.com','00000000-0000-4000-8000-000000098040',now()+interval '1 hour');
insert into public.hommio_product(customer_id,channel,external_id,title,status,shopify_pack_size)
values(98040,'dtc','gid://shopify/Product/98040','Merchant title','active',4);
set local role service_role;
do $$ begin
 if not public.hommio_apply_shopify_catalog_sync(98040,'old-only.myshopify.com','00000000-0000-4000-8000-000000098040',
    '2025-01-01 UTC','[{"external_id":"gid://shopify/Product/98040","title":"Source title","status":"active","price":"8.00"}]') then
    raise exception 'server role failed to run legacy sync'; end if;
end $$;
reset role;
do $$ begin
 if not exists(select from public.hommio_product where customer_id=98040 and title='Merchant title' and price='8.00'
     and shopify_pack_size=4 and source_scope_id is null) then raise exception 'legacy override or missing pack size lost'; end if;
end $$;
create unique index if not exists hi_product_catalog_store_key on public.hommio_product(customer_id,channel,source_scope_id,external_id) nulls not distinct;
alter table public.hommio_product drop constraint hommio_product_customer_id_channel_external_id_key;
do $$
declare
 a uuid; b uuid; shop text := 'hommio-p0a-demo.myshopify.com';
 gid text := 'gid://shopify/Product/998812'; new_gid text := 'gid://shopify/Product/998813';
 payload jsonb; run uuid := gen_random_uuid(); stamp timestamptz;
begin
 select scope_id into strict a from hi.scope where customer_id=9017 and scope_kind='store' and store_ref=shop and channel='dtc';
 insert into hi.scope(customer_id,channel,provider,account_ref,store_ref,scope_kind,state)
 values(9017,'dtc','shopify','test-b','test-b.myshopify.com','store','active') returning scope_id into b;
 insert into public.hommio_product(customer_id,channel,external_id,source_scope_id,title,status)
 values (9017,'dtc',gid,a,'A','active'),(9017,'dtc',gid,b,'B','active'),
 (9017,'dtc','gid://shopify/Product/998814',b,'B missing from A','active'),
 (9017,'dtc','gid://shopify/Product/998815',null,'Unknown source','active');
 update public.hommio_product set quikr_source='https://'||shop||'/products/test-a' where source_scope_id=a and external_id=gid;
 update public.customer_shopify_config set updated_at=now() where customer_id=9017 returning updated_at into strict stamp;
 insert into public.hommio_shopify_catalog_sync(customer_id,shop_domain,run_id,lease_until)
 values(9017,shop,run,now()+interval '1 hour');
 payload:=jsonb_build_array(jsonb_build_object('external_id',gid,'status','draft'));
 if public.hommio_apply_shopify_catalog_sync(9017,shop,gen_random_uuid(),stamp,payload) then raise exception 'invalid lease'; end if;
 if not public.hommio_apply_shopify_catalog_sync(9017,shop,run,stamp,payload) then raise exception 'snapshot refused'; end if;
 if not exists(select from public.hommio_product where external_id=gid and source_scope_id=a and status='draft') then raise exception 'A draft missed'; end if;
 if exists(select from public.hommio_product where source_scope_id=b and status<>'active') then raise exception 'snapshot A changed store B'; end if;
 if exists(select from public.hommio_product where title='Unknown source' and status<>'active') then raise exception 'unowned history was archived'; end if;
 update public.hommio_shopify_catalog_sync set run_id=run,lease_until=now()+interval '1 hour' where customer_id=9017;
 payload:=jsonb_build_array(jsonb_build_object('external_id',new_gid,'title','New A','status','active','quikr_source','https://'||shop||'/products/new','url','https://example.invalid/new'));
 if not public.hommio_apply_shopify_catalog_sync(9017,shop,run,stamp,payload) then raise exception 'new row refused'; end if;
 if not exists(select from public.hommio_product where external_id=new_gid and source_scope_id=a and status='active') then raise exception 'new row lost its store'; end if;
 if not exists(select from public.hommio_product_list_item i join public.hommio_product p on i.product_id=p.id where p.external_id=new_gid and p.source_scope_id=a) then raise exception 'featured publication missing'; end if;
 if not exists(select from public.hommio_shopify_catalog_sync where customer_id=9017 and added=1 and updated=0 and removed=1 and run_id is null) then raise exception 'wrong change counts'; end if;
 update public.hommio_shopify_catalog_sync set run_id=run,lease_until=now()+interval '1 hour' where customer_id=9017;
 payload:=jsonb_set(payload,'{0,url}','null');
 perform public.hommio_apply_shopify_catalog_sync(9017,shop,run,stamp,payload);
 if not exists(select from public.hommio_product where external_id=new_gid and source_scope_id=a and status='archived' and url='https://example.invalid/new') then raise exception 'withdrawal failed'; end if;
 -- Apply a fresh snapshot after withdrawal and then an in-place revision.
 payload:=jsonb_set(jsonb_set(payload,'{0,url}','"https://example.invalid/new"'),'{0,title}','"Updated source"');
 update public.hommio_shopify_catalog_sync set run_id=run,lease_until=now()+interval '1 hour' where customer_id=9017;
 perform public.hommio_apply_shopify_catalog_sync(9017,shop,run,stamp,payload);
 update public.hommio_shopify_catalog_sync set run_id=run,lease_until=now()+interval '1 hour' where customer_id=9017;
 payload:=jsonb_set(payload,'{0,title}','"Latest source"');
 perform public.hommio_apply_shopify_catalog_sync(9017,shop,run,stamp,payload);
 if not exists(select from public.hommio_product where external_id=new_gid and title='Latest source' and status='active' and source_scope_id=a)
 or not exists(select from public.hommio_shopify_catalog_sync where customer_id=9017 and added=0 and updated=1 and removed=0)
 then raise exception 'store-local update or receipt missing'; end if;
 -- An unowned original with the same external ID requires independent source evidence.
 update public.hommio_shopify_catalog_sync set run_id=run,lease_until=now()+interval '1 hour' where customer_id=9017;
 begin
   perform public.hommio_apply_shopify_catalog_sync(9017,shop,run,stamp,
      jsonb_build_array(jsonb_build_object('external_id','gid://shopify/Product/998815','status','active','title','unverified replacement')));
   raise exception 'ambiguous legacy product accepted';
 exception when raise_exception then
   if sqlerrm <> 'Resolve existing product store ownership before applying this snapshot.' then raise; end if;
 end;
 if not exists(select from public.hommio_shopify_catalog_sync where customer_id=9017 and run_id=run)
    or not exists(select from public.hommio_product where title='Unknown source' and source_scope_id is null and status='active')
    then raise exception 'unowned product refusal was partial'; end if;
 -- Switching from A to B must preserve B, even if that historical product has no source URL.
 update public.customer_shopify_config set shop_domain='test-b.myshopify.com' where customer_id=9017;
 if exists(select from public.hommio_product where source_scope_id=b and status<>'active') then raise exception 'binding switch archived the destination store'; end if;
 if exists(select from public.hommio_product where title='Unknown source' and status<>'active') then raise exception 'binding switch archived unresolved history'; end if;
 if has_function_privilege('anon','public.hommio_apply_shopify_catalog_sync(bigint,text,uuid,timestamptz,jsonb)','execute')
 or has_function_privilege('authenticated','public.hommio_apply_shopify_catalog_sync(bigint,text,uuid,timestamptz,jsonb)','execute')
 or has_function_privilege('service_role','public.hommio_apply_shopify_catalog_rows(bigint,text,uuid,timestamptz,jsonb)','execute')
 then raise exception 'daily writer grants are wider than existing contract'; end if;
 raise notice 'PASS authorized server only, merchant override, unchanged pack size, update receipt, ownership conflict rollback, binding switch, stale lease, same-ID draft, unknown history, other-store omissions, new-row ownership, receipt, featured publication, withdrawal';
end $$;
rollback;
