-- The existing Amazon writer remains security invoker. Only the service may resolve a verified seller's store.
begin;
create or replace function public.hommio_amazon_catalog_store(p_customer bigint,p_account uuid,p_seller text)
returns uuid language plpgsql security definer set search_path='' as $$
declare chosen uuid;
begin
  perform from public.reorder_selling_account a where a.customer_id=p_customer and a.id=p_account
    and a.seller_id=p_seller and a.status='active' for share;
  if not found then raise exception 'Amazon selling account changed'; end if;
  select s.scope_id into chosen from hi.scope s where s.customer_id=p_customer and s.channel='amazon'
    and s.provider='amazon' and s.scope_kind='store' and s.store_ref=p_seller and s.state='active' for share;
  if chosen is null and exists(select from hi.scope s where s.customer_id=p_customer and s.channel='amazon'
    and s.scope_kind='store' and s.provider='amazon') then
    raise exception 'Resolve the active Amazon seller store before applying this catalog.';
  end if;
  return chosen;
end $$;
revoke all on function public.hommio_amazon_catalog_store(bigint,uuid,text) from public,anon,authenticated;
grant execute on function public.hommio_amazon_catalog_store(bigint,uuid,text) to service_role;
CREATE OR REPLACE FUNCTION public.hommio_save_amazon_catalog(p_customer bigint, p_account uuid, p_seller text, p_marketplace text, p_domain text, p_marketplace_code text, p_started_at timestamp with time zone, p_products jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  store_id uuid;
  saved_count integer;
  archived_count integer;
begin
  -- Serialize publisher commits and recheck the scope after the external fetch.
  perform 1 from public.reorder_selling_account a
   where a.customer_id = p_customer and a.id = p_account and a.status = 'active'
     and a.seller_id = p_seller and a.marketplace_code = p_marketplace_code
     and coalesce(nullif(a.marketplace_id, ''), p_marketplace) = p_marketplace
     and regexp_replace(a.marketplace_domain, '^www\.', '') = p_domain
   for update;
  if not found then
    raise exception 'Amazon selling account changed';
  end if;

  if jsonb_typeof(p_products) is distinct from 'array' or p_started_at is null then
    raise exception 'A complete dated Amazon snapshot is required.';
  end if;
  if exists(select from jsonb_array_elements(p_products) i where i->>'asin' is null or i->>'asin' !~ '^[A-Z0-9]{10}$')
     or (select count(distinct i->>'asin') from jsonb_array_elements(p_products) i) <> jsonb_array_length(p_products) then
    raise exception 'Invalid or duplicate ASIN in this snapshot.';
  end if;
  store_id := public.hommio_amazon_catalog_store(p_customer,p_account,p_seller);

  insert into public.hommio_amazon_catalog_sync as sync
    (customer_id, selling_account_id, marketplace_id, seller_id, started_at)
  values (p_customer, p_account, p_marketplace, p_seller, p_started_at)
  on conflict (customer_id, selling_account_id, marketplace_id, seller_id)
  do update set started_at = excluded.started_at where sync.started_at < excluded.started_at;
  if not found then
    raise exception 'A newer Amazon catalog was already saved';
  end if;

  -- Adopt only rows with the original verified account, seller, market, ASIN and derived external key.
  if store_id is not null then
    update public.hommio_product p set source_scope_id=store_id
    where p.customer_id=p_customer and p.channel='amazon' and p.source_scope_id is null
      and (p.amazon_selling_account_id,p.amazon_seller_id,p.amazon_marketplace_id,p.amazon_marketplace) =
          (p_account,p_seller,p_marketplace,p_marketplace_code)
      and p.asin ~ '^[A-Z0-9]{10}$' and p.external_id=concat('sp-api:',p_marketplace,':',p_seller,':',p.asin);
  end if;
  if exists(select from jsonb_array_elements(p_products) i join public.hommio_product p
      on p.customer_id=p_customer and p.channel='amazon' and p.external_id=concat('sp-api:',p_marketplace,':',p_seller,':',i->>'asin')
      where p.source_scope_id is distinct from store_id or
        (p.amazon_selling_account_id,p.amazon_seller_id,p.amazon_marketplace_id,p.amazon_marketplace,p.asin) is distinct from
        (p_account,p_seller,p_marketplace,p_marketplace_code,i->>'asin')) then
    raise exception 'Resolve existing Amazon product ownership before applying this catalog.';
  end if;

  insert into public.hommio_product (
    customer_id, channel, source_scope_id, external_id, title, url, asin, image_url, brand, product_types,
    classifications, status, catalog_saved_at, amazon_selling_account_id, amazon_marketplace_id,
    amazon_marketplace, amazon_seller_id
  )
  select p_customer, 'amazon', store_id, concat('sp-api:', p_marketplace, ':', p_seller, ':', item.asin),
    item.title, concat('https://www.', p_domain, '/dp/', item.asin, '?smid=', p_seller),
    item.asin, item.image_url, item.brand, item.product_types, item.classifications,
    'active', now(), p_account, p_marketplace, p_marketplace_code, p_seller
  from jsonb_to_recordset(p_products) as item(
    asin text, title text, image_url text, brand text, product_types text[], classifications text[]
  )
  on conflict (customer_id, channel, source_scope_id, external_id) do update set
    title = excluded.title, url = excluded.url, asin = excluded.asin, image_url = excluded.image_url,
    brand = excluded.brand, product_types = excluded.product_types, classifications = excluded.classifications,
    status = excluded.status, catalog_saved_at = excluded.catalog_saved_at,
    amazon_selling_account_id = excluded.amazon_selling_account_id,
    amazon_marketplace_id = excluded.amazon_marketplace_id, amazon_marketplace = excluded.amazon_marketplace,
    amazon_seller_id = excluded.amazon_seller_id;
  get diagnostics saved_count = row_count;

  update public.hommio_product item set status = 'archived', catalog_saved_at = now()
   where (item.customer_id, item.channel, item.amazon_selling_account_id, item.amazon_marketplace_id, item.amazon_seller_id)
       = (p_customer, 'amazon', p_account, p_marketplace, p_seller)
     and item.source_scope_id is not distinct from store_id
     and item.status is distinct from 'archived'
     and not exists (select 1 from jsonb_array_elements(p_products) saved where saved->>'asin' = item.asin);
  get diagnostics archived_count = row_count;
  return jsonb_build_object('count', saved_count, 'archived', archived_count);
end
$function$;
revoke all on function public.hommio_save_amazon_catalog(bigint,uuid,text,text,text,text,timestamptz,jsonb) from public,anon,authenticated;
grant execute on function public.hommio_save_amazon_catalog(bigint,uuid,text,text,text,text,timestamptz,jsonb) to service_role;
commit;
