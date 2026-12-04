alter table public.hommio_product add column shopify_source_fields jsonb;

create table public.hommio_shopify_catalog_sync (
  customer_id bigint not null references public.customer(id) on delete cascade,
  shop_domain text not null,
  run_id uuid,
  lease_until timestamptz,
  synced_on date,
  finished_at timestamptz,
  added integer not null default 0,
  updated integer not null default 0,
  removed integer not null default 0,
  primary key (customer_id, shop_domain)
);

alter table public.hommio_shopify_catalog_sync enable row level security;
revoke all on public.hommio_shopify_catalog_sync from public, anon, authenticated;

create function public.hommio_claim_shopify_catalog_sync()
returns table (customer_id bigint, shop_domain text, run_id uuid, connection_updated_at timestamptz)
language plpgsql security definer set search_path = '' as $$
declare
  checked_at timestamptz := clock_timestamp();
  today date := (checked_at at time zone 'UTC')::date;
  candidate record;
  lease_id uuid := gen_random_uuid();
begin
  select cfg.customer_id, lower(cfg.shop_domain) as shop_domain, cfg.updated_at into candidate
  from public.customer_shopify_config cfg
  left join public.hommio_shopify_catalog_sync sync
    on sync.customer_id = cfg.customer_id and sync.shop_domain = lower(cfg.shop_domain)
  where cfg.status = 'active'
    and cfg.shop_domain ~* '^[a-z0-9][a-z0-9-]*[.]myshopify[.]com$'
    and cfg.access_token_ref <> ''
    and sync.synced_on is distinct from today
    and (sync.lease_until is null or sync.lease_until <= checked_at)
  order by sync.finished_at nulls first, cfg.customer_id
  limit 1 for update of cfg skip locked;
  if not found then return; end if;

  insert into public.hommio_shopify_catalog_sync as sync (customer_id, shop_domain, run_id, lease_until)
    values (candidate.customer_id, candidate.shop_domain, lease_id, checked_at + interval '1 hour')
  on conflict on constraint hommio_shopify_catalog_sync_pkey do update
    set run_id = excluded.run_id, lease_until = excluded.lease_until
    where sync.synced_on is distinct from today
      and (sync.lease_until is null or sync.lease_until <= checked_at);
  if found then
    return query select candidate.customer_id, candidate.shop_domain, lease_id, candidate.updated_at;
  end if;
end;
$$;

create function public.hommio_apply_shopify_catalog_sync(
  p_customer_id bigint, p_shop text, p_run_id uuid, p_connection_updated_at timestamptz, p_products jsonb
) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  checked_at timestamptz := clock_timestamp();
  incoming record;
  previous public.hommio_product%rowtype;
  source_fields jsonb;
  title_value text;
  tags_value text[];
  url_value text;
  added_count integer := 0;
  updated_count integer := 0;
  removed_count integer := 0;
begin
  -- Lock the binding before the lease, in the same order as the claim.
  perform 1 from public.customer_shopify_config cfg
    where cfg.customer_id = p_customer_id and lower(cfg.shop_domain) = p_shop and cfg.status = 'active'
      and cfg.updated_at is not distinct from p_connection_updated_at
    for update;
  if not found then return false; end if;

  perform 1 from public.hommio_shopify_catalog_sync sync
    where sync.customer_id = p_customer_id and sync.shop_domain = p_shop
      and sync.run_id = p_run_id and sync.lease_until > checked_at
    for update;
  if not found then return false; end if;

  if jsonb_typeof(p_products) is distinct from 'array' then
    raise exception 'A complete Shopify product array is required.';
  end if;

  for incoming in
    select * from jsonb_to_recordset(p_products) as product (
      external_id text, title text, tags text[], url text, handle text, vendor text, product_type text,
      status text, image_url text, price text, shopify_sku text, quikr_details text[], quikr_source text
    ) order by product.external_id
  loop
    if incoming.external_id is null or incoming.external_id !~ '^gid://shopify/Product/[0-9]+$'
       or incoming.status is null or incoming.status not in ('active', 'draft') then
      raise exception 'Invalid product in the Shopify catalog snapshot.';
    end if;

    if incoming.status = 'draft' then
      update public.hommio_product
      set status = 'draft', catalog_saved_at = checked_at
      where customer_id = p_customer_id and channel = 'dtc' and external_id = incoming.external_id
        and status is distinct from 'draft';
      if found then removed_count := removed_count + 1; end if;
      continue;
    end if;

    incoming.tags := coalesce(incoming.tags, '{}'::text[]);
    incoming.quikr_details := coalesce(incoming.quikr_details, '{}'::text[]);
    source_fields := jsonb_build_object('title', incoming.title, 'tags', incoming.tags, 'url', incoming.url);
    select * into previous from public.hommio_product
      where customer_id = p_customer_id and channel = 'dtc' and external_id = incoming.external_id
      for update;
    if not found then
      insert into public.hommio_product (
        customer_id, channel, external_id, title, tags, url, handle, vendor, product_type, status,
        image_url, price, shopify_sku, quikr_details, quikr_source, catalog_saved_at, shopify_source_fields
      ) values (
        p_customer_id, 'dtc', incoming.external_id, incoming.title, incoming.tags, incoming.url,
        incoming.handle, incoming.vendor, incoming.product_type, 'active', incoming.image_url,
        incoming.price, incoming.shopify_sku, incoming.quikr_details, incoming.quikr_source, checked_at, source_fields
      ) on conflict (customer_id, channel, external_id) do nothing;
      if found then
        added_count := added_count + 1;
        continue;
      end if;
      -- A concurrent manual import inserted the row first. Honor its saved values.
      select * into strict previous from public.hommio_product
        where customer_id = p_customer_id and channel = 'dtc' and external_id = incoming.external_id
        for update;
    end if;

    if previous.shopify_source_fields is null then
      title_value := coalesce(nullif(previous.title, ''), incoming.title);
      tags_value := previous.tags;
      url_value := coalesce(previous.url, incoming.url);
    else
      title_value := case when previous.title is distinct from (previous.shopify_source_fields ->> 'title')
        then previous.title else incoming.title end;
      tags_value := case when to_jsonb(previous.tags) is distinct from (previous.shopify_source_fields -> 'tags')
        then previous.tags else incoming.tags end;
      url_value := case when previous.url is distinct from (previous.shopify_source_fields ->> 'url')
        then previous.url else incoming.url end;
    end if;

    if row(previous.title, previous.tags, previous.url, previous.handle, previous.vendor, previous.product_type,
           previous.status, previous.image_url, previous.price, previous.shopify_sku, previous.quikr_details, previous.quikr_source)
       is distinct from
       row(title_value, tags_value, url_value, incoming.handle, incoming.vendor, incoming.product_type,
           'active'::text, incoming.image_url, incoming.price, incoming.shopify_sku, incoming.quikr_details, incoming.quikr_source) then
      update public.hommio_product set title = title_value, tags = tags_value, url = url_value,
        handle = incoming.handle, vendor = incoming.vendor, product_type = incoming.product_type,
        status = 'active', image_url = incoming.image_url, price = incoming.price, shopify_sku = incoming.shopify_sku,
        quikr_details = incoming.quikr_details, quikr_source = incoming.quikr_source,
        catalog_saved_at = checked_at, shopify_source_fields = source_fields
      where id = previous.id;
      if previous.status = 'draft' then
        added_count := added_count + 1;
      else
        updated_count := updated_count + 1;
      end if;
    elsif previous.shopify_source_fields is distinct from source_fields then
      update public.hommio_product set shopify_source_fields = source_fields where id = previous.id;
    end if;
  end loop;

  update public.hommio_shopify_catalog_sync sync
    set run_id = null, lease_until = null, synced_on = (checked_at at time zone 'UTC')::date,
        finished_at = checked_at, added = added_count, updated = updated_count, removed = removed_count
    where sync.customer_id = p_customer_id and sync.shop_domain = p_shop;
  return true;
end;
$$;

create function public.hommio_read_shopify_catalog_sync(p_customer_id bigint)
returns table (finished_at timestamptz, added integer, updated integer, removed integer)
language sql stable security definer set search_path = '' as $$
  select sync.finished_at, sync.added, sync.updated, sync.removed
  from public.customer_shopify_config cfg
  join public.hommio_shopify_catalog_sync sync
    on sync.customer_id = cfg.customer_id and sync.shop_domain = lower(cfg.shop_domain)
  where cfg.customer_id = p_customer_id and cfg.status = 'active'
    and sync.finished_at is not null and (sync.added > 0 or sync.updated > 0 or sync.removed > 0)
$$;

revoke all on function public.hommio_claim_shopify_catalog_sync() from public, anon, authenticated;
revoke all on function public.hommio_apply_shopify_catalog_sync(bigint, text, uuid, timestamptz, jsonb) from public, anon, authenticated;
revoke all on function public.hommio_read_shopify_catalog_sync(bigint) from public, anon, authenticated;
grant execute on function public.hommio_claim_shopify_catalog_sync() to service_role;
grant execute on function public.hommio_apply_shopify_catalog_sync(bigint, text, uuid, timestamptz, jsonb) to service_role;
grant execute on function public.hommio_read_shopify_catalog_sync(bigint) to service_role;
