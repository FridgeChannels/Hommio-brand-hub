alter table public.hommio_product
  add column amazon_selling_account_id uuid,
  add column amazon_marketplace_id text,
  add column amazon_marketplace text,
  add column amazon_seller_id text,
  add foreign key (amazon_selling_account_id, customer_id)
    references public.reorder_selling_account (id, customer_id);

create index hommio_product_amazon_catalog_scope
  on public.hommio_product (customer_id, amazon_selling_account_id, amazon_marketplace_id, amazon_seller_id)
  where channel = 'amazon' and amazon_selling_account_id is not null;

create table public.hommio_amazon_catalog_sync (
  customer_id bigint not null,
  selling_account_id uuid not null,
  marketplace_id text not null,
  seller_id text not null,
  started_at timestamptz not null,
  primary key (customer_id, selling_account_id, marketplace_id, seller_id),
  foreign key (selling_account_id, customer_id) references public.reorder_selling_account (id, customer_id)
);
alter table public.hommio_amazon_catalog_sync enable row level security;
revoke all on public.hommio_amazon_catalog_sync from public, anon, authenticated;
grant select, insert, update on public.hommio_amazon_catalog_sync to service_role;

create function public.hommio_save_amazon_catalog(
  p_customer bigint, p_account uuid, p_seller text, p_marketplace text, p_domain text,
  p_marketplace_code text, p_started_at timestamptz, p_products jsonb
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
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

  insert into public.hommio_amazon_catalog_sync as sync
    (customer_id, selling_account_id, marketplace_id, seller_id, started_at)
  values (p_customer, p_account, p_marketplace, p_seller, p_started_at)
  on conflict (customer_id, selling_account_id, marketplace_id, seller_id)
  do update set started_at = excluded.started_at where sync.started_at < excluded.started_at;
  if not found then
    raise exception 'A newer Amazon catalog was already saved';
  end if;

  insert into public.hommio_product (
    customer_id, channel, external_id, title, url, asin, image_url, brand, product_types,
    classifications, status, catalog_saved_at, amazon_selling_account_id, amazon_marketplace_id,
    amazon_marketplace, amazon_seller_id
  )
  select p_customer, 'amazon', concat('sp-api:', p_marketplace, ':', p_seller, ':', item.asin),
    item.title, concat('https://www.', p_domain, '/dp/', item.asin, '?smid=', p_seller),
    item.asin, item.image_url, item.brand, item.product_types, item.classifications,
    'active', now(), p_account, p_marketplace, p_marketplace_code, p_seller
  from jsonb_to_recordset(p_products) as item(
    asin text, title text, image_url text, brand text, product_types text[], classifications text[]
  )
  on conflict (customer_id, channel, external_id) do update set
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
     and item.status is distinct from 'archived'
     and not exists (select 1 from jsonb_array_elements(p_products) saved where saved->>'asin' = item.asin);
  get diagnostics archived_count = row_count;
  return jsonb_build_object('count', saved_count, 'archived', archived_count);
end
$$;

create function public.hommio_amazon_catalog_offers(p_customer bigint)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_object_agg(item.url, coalesce(
    item.status = 'active' and a.status = 'active'
    and a.seller_id = item.amazon_seller_id and a.marketplace_code = item.amazon_marketplace
    and coalesce(nullif(a.marketplace_id, ''), item.amazon_marketplace_id) = item.amazon_marketplace_id
    and item.url = concat('https://www.', regexp_replace(a.marketplace_domain, '^www\.', ''),
      '/dp/', item.asin, '?smid=', item.amazon_seller_id), false)), '{}'::jsonb)
  from public.hommio_product item
  join public.reorder_selling_account a on (a.id, a.customer_id) = (item.amazon_selling_account_id, item.customer_id)
  where item.customer_id = p_customer and item.channel = 'amazon' and item.url is not null
$$;

revoke all on function public.hommio_save_amazon_catalog(bigint,uuid,text,text,text,text,timestamptz,jsonb),
  public.hommio_amazon_catalog_offers(bigint) from public, anon, authenticated;
grant execute on function public.hommio_save_amazon_catalog(bigint,uuid,text,text,text,text,timestamptz,jsonb),
  public.hommio_amazon_catalog_offers(bigint) to service_role;
