-- Rehearsal candidate. Keep the pre-existing three-column constraint during writer rollout.
begin;
create unique index if not exists hi_product_catalog_store_key on public.hommio_product
    (customer_id, channel, source_scope_id, external_id) nulls not distinct;

-- Call only after locking the active Shopify binding. Refuse a partial store rollout.
create or replace function hi.shopify_catalog_write_scope(p_customer bigint, p_shop text)
returns uuid language plpgsql set search_path='' as $$
declare
  store_id uuid;
begin
  select s.scope_id into strict store_id from hi.scope s
  where s.customer_id=p_customer and s.channel='dtc' and s.provider='shopify'
    and s.scope_kind='store' and s.store_ref=p_shop and s.state='active' for share;
  return store_id;
exception when no_data_found then
  if exists(select from hi.scope s where s.customer_id=p_customer and s.channel='dtc'
      and s.provider='shopify' and s.scope_kind='store') then
    raise exception 'Active Shopify binding has no matching active catalog store.';
  end if;
  return null;
end $$;
revoke all on function hi.shopify_catalog_write_scope(bigint,text) from public, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.hommio_guard_shopify_catalog_insert()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  current_shop text;
  previous_source jsonb;
begin
  -- Imports use INSERT ... ON CONFLICT. Take the binding lock before the product lock.
  select lower(cfg.shop_domain) into current_shop from public.customer_shopify_config cfg
  where cfg.customer_id = new.customer_id and cfg.status = 'active'
    and starts_with(new.quikr_source, 'https://' || lower(cfg.shop_domain) || '/')
  for share;
  if not found then raise exception 'The Shopify store changed. Review the current store before importing.'; end if;

  if new.source_scope_id is not null and
     new.source_scope_id is distinct from hi.shopify_catalog_write_scope(new.customer_id,current_shop) then
    raise exception 'Product store differs from its source binding.';
  end if;
  if new.shopify_source_fields ? 'url' then
    select p.shopify_source_fields into previous_source from public.hommio_product p
    where p.customer_id = new.customer_id and p.channel = 'dtc' and p.external_id = new.external_id
      and p.source_scope_id is not distinct from new.source_scope_id
      and starts_with(p.quikr_source, 'https://' || current_shop || '/') for update;

    if new.shopify_source_fields -> 'url' = 'null'::jsonb then
      if new.status = 'active' and previous_source ->> 'url' is not null then
        new.status := 'archived';
      end if;
      new.shopify_source_fields := coalesce(previous_source, new.shopify_source_fields);
    elsif previous_source is not null then
      new.shopify_source_fields := jsonb_set(previous_source, '{url}', new.shopify_source_fields -> 'url');
    end if;
  end if;
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.hommio_archive_previous_shopify_catalog()
returns trigger language plpgsql security definer set search_path='' as $$
declare
  legacy boolean;
begin
  select not exists(select from hi.scope s where s.customer_id=new.customer_id and s.channel='dtc'
    and s.provider='shopify' and s.scope_kind='store') into legacy;
  update public.hommio_product p set status='archived', catalog_saved_at=clock_timestamp()
  where p.customer_id=new.customer_id and p.channel='dtc' and p.status is distinct from 'archived'
    and p.external_id ~ '^gid://shopify/Product/[0-9]+$'
    and (exists(select from hi.scope s where s.customer_id=p.customer_id and s.scope_id=p.source_scope_id
          and s.channel='dtc' and s.provider='shopify' and s.scope_kind='store' and s.store_ref=lower(old.shop_domain))
      or (p.source_scope_id is null and
          (starts_with(p.quikr_source,'https://'||lower(old.shop_domain)||'/')
           or (legacy and starts_with(p.quikr_source,'https://'||lower(new.shop_domain)||'/') is not true))));
  return new;
end $$;

CREATE OR REPLACE FUNCTION public.hommio_apply_shopify_catalog_rows(p_customer_id bigint, p_shop text, p_run_id uuid, p_connection_updated_at timestamp with time zone, p_products jsonb)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  checked_at timestamptz := clock_timestamp();
  store_id uuid;
  incoming record;
  previous public.hommio_product%rowtype;
  source_fields jsonb;
  title_value text;
  tags_value text[];
  url_value text;
  pack_size_value integer;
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

  store_id := hi.shopify_catalog_write_scope(p_customer_id, p_shop);

  for incoming in
    select product.*, item ? 'shopify_pack_size' as pack_size_supplied
    from jsonb_array_elements(p_products) item
    cross join lateral jsonb_to_record(item) as product (
      external_id text, title text, tags text[], url text, handle text, vendor text, product_type text,
      status text, image_url text, price text, shopify_sku text, quikr_details text[], quikr_source text, shopify_pack_size integer
    ) order by product.external_id
  loop
    if incoming.external_id is null or incoming.external_id !~ '^gid://shopify/Product/[0-9]+$'
       or incoming.status is null or incoming.status not in ('active', 'draft') then
      raise exception 'Invalid product in the Shopify catalog snapshot.';
    end if;

    if incoming.quikr_source is not null and not starts_with(incoming.quikr_source, 'https://' || p_shop || '/') then
      raise exception 'Product source differs from the locked Shopify binding.';
    end if;
    if store_id is not null and exists(select from public.hommio_product p
        where p.customer_id=p_customer_id and p.channel='dtc' and p.external_id=incoming.external_id
          and p.source_scope_id is null and (p.quikr_source is null or starts_with(p.quikr_source,'https://'||p_shop||'/'))) then
      raise exception 'Resolve existing product store ownership before applying this snapshot.';
    end if;

    if incoming.status = 'draft' then
      update public.hommio_product
      set status = 'draft', catalog_saved_at = checked_at
      where customer_id = p_customer_id and channel = 'dtc' and external_id = incoming.external_id
        and source_scope_id is not distinct from store_id
        and status is distinct from 'draft';
      if found then removed_count := removed_count + 1; end if;
      continue;
    end if;

    incoming.tags := coalesce(incoming.tags, '{}'::text[]);
    incoming.quikr_details := coalesce(incoming.quikr_details, '{}'::text[]);
    source_fields := jsonb_build_object('title', incoming.title, 'tags', incoming.tags, 'url', incoming.url);
    select * into previous from public.hommio_product
      where customer_id = p_customer_id and channel = 'dtc' and external_id = incoming.external_id
        and source_scope_id is not distinct from store_id
      for update;
    if not found then
      insert into public.hommio_product (
        customer_id, channel, source_scope_id, external_id, title, tags, url, handle, vendor, product_type, status,
        image_url, price, shopify_sku, quikr_details, quikr_source, catalog_saved_at, shopify_source_fields, shopify_pack_size
      ) values (
        p_customer_id, 'dtc', store_id, incoming.external_id, incoming.title, incoming.tags, incoming.url,
        incoming.handle, incoming.vendor, incoming.product_type, 'active', incoming.image_url,
        incoming.price, incoming.shopify_sku, incoming.quikr_details, incoming.quikr_source, checked_at, source_fields, incoming.shopify_pack_size
      ) on conflict (customer_id, channel, source_scope_id, external_id) do nothing;
      if found then
        added_count := added_count + 1;
        continue;
      end if;
      -- A concurrent manual import inserted the row first. Honor its saved values.
      select * into strict previous from public.hommio_product
        where customer_id = p_customer_id and channel = 'dtc' and external_id = incoming.external_id
        and source_scope_id is not distinct from store_id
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

    pack_size_value := case when incoming.pack_size_supplied then incoming.shopify_pack_size
      else previous.shopify_pack_size end;

    if row(previous.title, previous.tags, previous.url, previous.handle, previous.vendor, previous.product_type,
           previous.status, previous.image_url, previous.price, previous.shopify_sku, previous.quikr_details, previous.quikr_source, previous.shopify_pack_size)
       is distinct from
       row(title_value, tags_value, url_value, incoming.handle, incoming.vendor, incoming.product_type,
           'active'::text, incoming.image_url, incoming.price, incoming.shopify_sku, incoming.quikr_details, incoming.quikr_source, pack_size_value) then
      update public.hommio_product set title = title_value, tags = tags_value, url = url_value,
        handle = incoming.handle, vendor = incoming.vendor, product_type = incoming.product_type,
        status = 'active', image_url = incoming.image_url, price = incoming.price, shopify_sku = incoming.shopify_sku,
        quikr_details = incoming.quikr_details, quikr_source = incoming.quikr_source, shopify_pack_size = pack_size_value,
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
    set run_id = null, lease_until = null, synced_on = (checked_at at time zone 'America/New_York')::date,
        finished_at = checked_at, added = added_count, updated = updated_count, removed = removed_count
    where sync.customer_id = p_customer_id and sync.shop_domain = p_shop;
  return true;
end;
$function$;

CREATE OR REPLACE FUNCTION public.hommio_apply_shopify_catalog_sync(p_customer_id bigint, p_shop text, p_run_id uuid, p_connection_updated_at timestamp with time zone, p_products jsonb)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  store_id uuid;
  archived integer;
  listed_products jsonb;
begin
  perform 1 from public.customer_shopify_config cfg
    where cfg.customer_id = p_customer_id and lower(cfg.shop_domain) = p_shop and cfg.status = 'active'
      and cfg.updated_at is not distinct from p_connection_updated_at for update;
  if not found then return false; end if;

  if jsonb_typeof(p_products) is distinct from 'array' then
    raise exception 'A complete Shopify product array is required.';
  end if;

  store_id := hi.shopify_catalog_write_scope(p_customer_id, p_shop);

  -- Retain the last actual source URL when Shopify confirms an Online Store withdrawal.
  select coalesce(jsonb_agg(item), '[]'::jsonb) into listed_products
  from jsonb_array_elements(p_products) item
  where not exists (
    select from public.hommio_product p
    where item->>'status' = 'active' and item->'url' = 'null'::jsonb
      and p.customer_id = p_customer_id and p.channel = 'dtc' and p.source_scope_id is not distinct from store_id and p.external_id = item->>'external_id'
      and starts_with(p.quikr_source, 'https://' || p_shop || '/') and p.shopify_source_fields->>'url' is not null
  );

  if not public.hommio_apply_shopify_catalog_rows(p_customer_id, p_shop, p_run_id, p_connection_updated_at, listed_products) then
    return false;
  end if;
  -- Complete active/draft snapshots also cover Shopify imports predating quikr_source.
  with incoming as materialized (select item->>'external_id' as id from jsonb_array_elements(listed_products) item)
  update public.hommio_product p set status = 'archived', catalog_saved_at = clock_timestamp()
    where p.customer_id = p_customer_id and p.channel = 'dtc' and p.source_scope_id is not distinct from store_id and p.status is distinct from 'archived'
      and p.external_id ~ '^gid://shopify/Product/[0-9]+$'
      and (p.quikr_source is null or starts_with(p.quikr_source, 'https://' || p_shop || '/'))
      and not exists (select from incoming where incoming.id = p.external_id);
  get diagnostics archived = row_count;
  if archived > 0 then
    update public.hommio_shopify_catalog_sync set removed = removed + archived
      where customer_id = p_customer_id and shop_domain = p_shop;
  end if;
  perform public.hommio_refresh_dtc_featured_catalog(p_customer_id, listed_products);
  return true;
end;
$function$;

revoke all on function public.hommio_apply_shopify_catalog_rows(bigint,text,uuid,timestamptz,jsonb) from public, anon, authenticated, service_role;
revoke all on function public.hommio_apply_shopify_catalog_sync(bigint,text,uuid,timestamptz,jsonb) from public, anon, authenticated;
grant execute on function public.hommio_apply_shopify_catalog_sync(bigint,text,uuid,timestamptz,jsonb) to service_role;
commit;
