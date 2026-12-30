alter table public.hommio_product add column amazon_offers jsonb
  check (jsonb_typeof(amazon_offers) = 'array');

-- Keep the polling lease independent from the last successful catalog version.
create table public.hommio_amazon_poll (
  customer_id bigint not null,
  account_id uuid not null,
  claimed_at timestamptz not null,
  primary key(customer_id, account_id),
  foreign key(account_id, customer_id) references public.reorder_selling_account(id, customer_id) on delete cascade
);
alter table public.hommio_amazon_poll enable row level security;
revoke all on public.hommio_amazon_poll from public, anon, authenticated;
grant select, insert, update on public.hommio_amazon_poll to service_role;

create function public.hommio_claim_amazon_poll(p_customer bigint, p_account uuid)
returns boolean language plpgsql security invoker set search_path = '' as $$
begin
  insert into public.hommio_amazon_poll as poll values (p_customer, p_account, now())
  on conflict (customer_id, account_id) do update set claimed_at = excluded.claimed_at
    where poll.claimed_at <= now() - interval '14 minutes';
  return found;
end
$$;
revoke all on function public.hommio_claim_amazon_poll(bigint,uuid) from public, anon, authenticated;
grant execute on function public.hommio_claim_amazon_poll(bigint,uuid) to service_role;

create or replace function public.hommio_save_amazon_catalog(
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
    amazon_marketplace, amazon_seller_id, amazon_offers
  )
  select p_customer, 'amazon', concat('sp-api:', p_marketplace, ':', p_seller, ':', item.asin),
    item.title, concat('https://www.', p_domain, '/dp/', item.asin, '?smid=', p_seller),
    item.asin, item.image_url, item.brand, item.product_types, item.classifications,
    'active', now(), p_account, p_marketplace, p_marketplace_code, p_seller, coalesce(item.amazon_offers, '[]'::jsonb)
  from jsonb_to_recordset(p_products) as item(
    asin text, title text, image_url text, brand text, product_types text[], classifications text[], amazon_offers jsonb
  )
  on conflict (customer_id, channel, external_id) do update set
    title = excluded.title, url = excluded.url, asin = excluded.asin, image_url = excluded.image_url,
    brand = excluded.brand, product_types = excluded.product_types, classifications = excluded.classifications,
    status = excluded.status, catalog_saved_at = excluded.catalog_saved_at,
    amazon_selling_account_id = excluded.amazon_selling_account_id,
    amazon_marketplace_id = excluded.amazon_marketplace_id, amazon_marketplace = excluded.amazon_marketplace,
    amazon_seller_id = excluded.amazon_seller_id, amazon_offers = excluded.amazon_offers;
  get diagnostics saved_count = row_count;

  update public.hommio_product item set status = 'archived', amazon_offers = '[]', catalog_saved_at = now()
   where (item.customer_id, item.channel, item.amazon_selling_account_id, item.amazon_marketplace_id, item.amazon_seller_id)
       = (p_customer, 'amazon', p_account, p_marketplace, p_seller)
     and item.status is distinct from 'archived'
     and not exists (select 1 from jsonb_array_elements(p_products) saved where saved->>'asin' = item.asin);
  get diagnostics archived_count = row_count;
  return jsonb_build_object('count', saved_count, 'archived', archived_count);
end
$$;
