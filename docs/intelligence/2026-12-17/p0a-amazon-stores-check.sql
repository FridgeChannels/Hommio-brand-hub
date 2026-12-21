begin;
do $$ begin if current_database() !~ '^p0a_catalog_[0-9a-f]{12}$' then raise exception 'restored catalog only'; end if; end $$;
-- First verify a legacy seller without registered scopes while the old unique key is still present.
insert into public.customer(id) values(998130);
insert into public.reorder_selling_account(id,customer_id,label,marketplace_code,marketplace_domain,marketplace_id,seller_id,storefront_url,status)
values('00000000-0000-4000-8000-000000000104',998130,'Legacy','US','amazon.com','USM','STORE03','https://example.invalid/legacy','active');
set local role service_role;
select public.hommio_save_amazon_catalog(998130,'00000000-0000-4000-8000-000000000104','STORE03','USM','amazon.com','US',
  '2025-01-01 UTC','[{"asin":"B099999998","title":"Legacy","product_types":[],"classifications":[]}]');
reset role;
do $$ begin if not exists(select from public.hommio_product where customer_id=998130 and asin='B099999998' and source_scope_id is null and title='Legacy')
 then raise exception 'legacy seller cannot save'; end if; end $$;
alter table public.hommio_product drop constraint hommio_product_customer_id_channel_external_id_key;
insert into public.reorder_selling_account(id,customer_id,label,marketplace_code,marketplace_domain,marketplace_id,seller_id,storefront_url,status)
values('00000000-0000-4000-8000-000000000101',9017,'A US','US','amazon.com','USM','STORE01','https://example.invalid/a','active'),
('00000000-0000-4000-8000-000000000102',9017,'A CA','CA','amazon.ca','CAM','STORE01','https://example.invalid/b','active'),
('00000000-0000-4000-8000-000000000103',9017,'B US','US','amazon.com','USM','STORE02','https://example.invalid/c','active');
insert into hi.scope(customer_id,channel,provider,account_ref,store_ref,scope_kind,state)
select 9017,'amazon','amazon',s,s,'store','active' from unnest(array['STORE01','STORE02']) s;
insert into public.hommio_product(customer_id,channel,external_id,title,asin,status,amazon_selling_account_id,amazon_seller_id,amazon_marketplace_id,amazon_marketplace)
values(9017,'amazon','sp-api:USM:STORE01:B099999999','Legacy verified','B099999999','active','00000000-0000-4000-8000-000000000101','STORE01','USM','US');
insert into public.hommio_product(customer_id,channel,external_id,title,asin,status)
values(9017,'amazon','sp-api:USM:STORE01:B099999997','Unverified','B099999997','active');
set local role service_role;
do $$
declare acct record; response jsonb; items jsonb := '[{"asin":"B099999999","title":"Vanilla","product_types":[],"classifications":[]}]';
begin
 for acct in select * from public.reorder_selling_account where customer_id=9017 and seller_id in ('STORE01','STORE02') loop
  response:=public.hommio_save_amazon_catalog(9017,acct.id,acct.seller_id,acct.marketplace_id,acct.marketplace_domain,
    acct.marketplace_code,'2025-01-01 UTC',items);
  if response <> '{"count":1,"archived":0}' then raise exception 'source receipt %',response; end if;
 end loop;
 response:=public.hommio_save_amazon_catalog(9017,'00000000-0000-4000-8000-000000000101','STORE01','USM','amazon.com','US','2025-01-02 UTC','[]');
 if response <> '{"count":0,"archived":1}' then raise exception 'bad absence receipt %',response; end if;
 begin
  perform public.hommio_save_amazon_catalog(9017,'00000000-0000-4000-8000-000000000101','STORE01','USM','amazon.com','US','2025-01-01 UTC',items);
  raise exception 'stale update accepted';
 exception when raise_exception then if sqlerrm <> 'A newer Amazon catalog was already saved' then raise; end if; end;
 begin
  perform public.hommio_save_amazon_catalog(9017,'00000000-0000-4000-8000-000000000101','STORE01','USM','amazon.com','US',
      '2025-01-03 UTC','[{"asin":"B099999997","title":"Ambiguous","product_types":[],"classifications":[]}]');
  raise exception 'ambiguous source accepted';
 exception when raise_exception then if sqlerrm <> 'Resolve existing Amazon product ownership before applying this catalog.' then raise; end if; end;
 begin
  perform public.hommio_save_amazon_catalog(9017,'00000000-0000-4000-8000-000000000101','STORE01','USM','amazon.com','US','2025-01-03 UTC',null);
  raise exception 'missing payload accepted as empty';
 exception when raise_exception then if sqlerrm <> 'A complete dated Amazon snapshot is required.' then raise; end if; end;
end $$;
reset role;
do $$
begin
 if (select count(*) from public.hommio_product where customer_id=9017 and asin='B099999999')<>3
 or (select count(*) from public.hommio_product p join hi.scope s on p.source_scope_id=s.scope_id and s.store_ref=p.amazon_seller_id
     where p.customer_id=9017 and p.asin='B099999999' and (case when p.amazon_marketplace='US' and s.store_ref='STORE01' then p.status='archived' else p.status='active' end))<>3
 then raise exception 'seller/market identity or isolation failed'; end if;
 if not exists(select from public.hommio_product where customer_id=9017 and asin='B099999997' and source_scope_id is null and title='Unverified' and status='active')
 or not exists(select from public.hommio_amazon_catalog_sync where customer_id=9017 and selling_account_id='00000000-0000-4000-8000-000000000101' and started_at='2025-01-02 UTC')
 or has_function_privilege('authenticated','public.hommio_amazon_catalog_store(bigint,uuid,text)','execute')
 then raise exception 'refusal damaged receipt, legacy row or role grants'; end if;
 raise notice 'PASS legacy seller, unknown ownership and failed receipt rollback, missing payload, service-role source API, same ASIN in two markets and two sellers, verified legacy adoption, scoped absence and stale refusal';
end $$;
rollback;
