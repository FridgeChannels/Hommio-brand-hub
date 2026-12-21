begin;
do $$ begin
 if current_database() !~ '^p0a_catalog_[0-9a-f]{12}$' then raise exception 'restored catalog only'; end if;
end $$;
alter table public.hommio_product drop constraint hommio_product_customer_id_channel_external_id_key;
do $$
declare
 shop text := 'hommio-p0a-demo.myshopify.com';
 b_shop text := 'store-b.myshopify.com';
 a uuid; b uuid; stamp timestamptz; gid text := 'gid://shopify/Product/998905';
 payload jsonb; response jsonb; b_row uuid; a_row uuid;
begin
 select scope_id into strict a from hi.scope where customer_id=9017 and channel='dtc' and scope_kind='store' and store_ref=shop;
 insert into hi.scope(customer_id,channel,provider,account_ref,store_ref,scope_kind,state)
 values(9017,'dtc','shopify','store-b',b_shop,'store','active') returning scope_id into b;
 insert into public.hommio_product(customer_id,channel,source_scope_id,external_id,status,title,tags)
 values(9017,'dtc',b,gid,'active','B original',array['B only']) returning id into b_row;
 update public.customer_shopify_config set updated_at=clock_timestamp() where customer_id=9017 returning updated_at into strict stamp;
 payload:=jsonb_build_array(jsonb_build_object('external_id',gid,'title','A imported','status','active','tags',array['A'],
   'shopify_pack_size',6,'url','https://brand.example/product','quikr_source','https://'||shop||'/products/one'));
 response:=public.hommio_import_shopify_catalog(9017,shop,stamp,payload);
 if response <> '{"added":1,"updated":0,"count":1}'::jsonb then raise exception 'wrong insertion receipt %', response; end if;
 select id into strict a_row from public.hommio_product where customer_id=9017 and external_id=gid and source_scope_id=a;
 update public.hommio_product set tags=array['A custom'],url='https://brand.example/custom' where id=a_row;
 payload:=jsonb_build_array(((payload->0)-'shopify_pack_size')||'{"title":"A new title","tags":["source new"]}');
 response:=public.hommio_import_shopify_catalog(9017,shop,stamp,payload);
 if response <> '{"added":0,"updated":1,"count":1}'::jsonb then raise exception 'wrong update receipt %',response; end if;
 if not exists(select from public.hommio_product where id=a_row and title='A new title' and tags=array['A custom']
   and url='https://brand.example/custom' and shopify_pack_size=6)
 or not exists(select from public.hommio_product where id=b_row and title='B original' and tags=array['B only'] and status='active')
 or not exists(select from public.hommio_product_list_item where customer_id=9017 and product_id=a_row)
 or exists(select from public.hommio_product_list_item where customer_id=9017 and product_id=b_row)
 then raise exception 'catalog import crossed scope or lost merchant fields'; end if;
 begin
   perform public.hommio_import_shopify_catalog(9017,shop,stamp,
     jsonb_set(payload,'{0,title}','"Must roll back"')||jsonb_set(jsonb_set(payload,'{0,external_id}','"gid://shopify/Product/998906"'),'{0,status}','"draft"'));
   raise exception 'invalid batch accepted';
 exception when raise_exception then if sqlerrm <> 'Selected product does not match the Shopify preview.' then raise; end if; end;
 if not exists(select from public.hommio_product where id=a_row and title='A new title') then raise exception 'partial write survived'; end if;
 update public.customer_shopify_config set shop_domain=b_shop,updated_at=clock_timestamp() where customer_id=9017;
 begin
   perform public.hommio_import_shopify_catalog(9017,shop,stamp,payload);
   raise exception 'old store accepted';
 exception when raise_exception then if sqlerrm <> 'The Shopify connection changed. Review the current store before importing.' then raise; end if; end;
 update public.customer_shopify_config set shop_domain=shop,updated_at=stamp+interval '1 second' where customer_id=9017;
 begin
   perform public.hommio_import_shopify_catalog(9017,shop,stamp,payload);
   raise exception 'rebound store accepted stale preview';
 exception when raise_exception then if sqlerrm <> 'The Shopify connection changed. Review the current store before importing.' then raise; end if; end;
 if has_function_privilege('anon','public.hommio_import_shopify_catalog(bigint,text,timestamptz,jsonb)','execute')
 or has_function_privilege('authenticated','public.hommio_import_shopify_catalog(bigint,text,timestamptz,jsonb)','execute')
 or not has_function_privilege('service_role','public.hommio_import_shopify_catalog(bigint,text,timestamptz,jsonb)','execute')
 then raise exception 'wrong role grants'; end if;
 raise notice 'PASS same-GID import and receipt, independent merchant fields, selected featured UUID, atomic refusal, switched binding and same-domain rebind, service-only';
end $$;
rollback;
