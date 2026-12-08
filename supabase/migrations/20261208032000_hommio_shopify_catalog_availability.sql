create function public.hommio_archive_previous_shopify_catalog()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.hommio_product p set status = 'archived', catalog_saved_at = clock_timestamp()
  where p.customer_id = new.customer_id and p.channel = 'dtc'
    and p.external_id ~ '^gid://shopify/Product/[0-9]+$' and p.status is distinct from 'archived'
    and starts_with(p.quikr_source, 'https://' || lower(new.shop_domain) || '/') is not true;
  return new;
end;
$$;

create trigger hommio_archive_previous_shopify_catalog
after update of shop_domain on public.customer_shopify_config
for each row when (lower(old.shop_domain) is distinct from lower(new.shop_domain))
execute function public.hommio_archive_previous_shopify_catalog();

create function public.hommio_guard_shopify_catalog_insert()
returns trigger language plpgsql security definer set search_path = '' as $$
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

  if new.shopify_source_fields ? 'url' then
    select p.shopify_source_fields into previous_source from public.hommio_product p
    where p.customer_id = new.customer_id and p.channel = 'dtc' and p.external_id = new.external_id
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
$$;

create trigger hommio_guard_shopify_catalog_insert
before insert on public.hommio_product
for each row when (new.channel = 'dtc' and new.external_id ~ '^gid://shopify/Product/[0-9]+$'
  and new.quikr_source ~ '^https://[a-z0-9][a-z0-9-]*[.]myshopify[.]com/')
execute function public.hommio_guard_shopify_catalog_insert();

revoke all on function public.hommio_archive_previous_shopify_catalog(), public.hommio_guard_shopify_catalog_insert()
  from public, anon, authenticated;

-- For existing bindings, backfill rows with a known former store or a known inactive Shopify status.
update public.hommio_product p set status = 'archived', catalog_saved_at = clock_timestamp()
from public.customer_shopify_config cfg
where p.customer_id = cfg.customer_id and p.channel = 'dtc' and cfg.status = 'active'
  and p.external_id ~ '^gid://shopify/Product/[0-9]+$' and p.status is distinct from 'archived'
  and (p.status = 'unlisted' or (p.quikr_source ~ '^https://[a-z0-9][a-z0-9-]*[.]myshopify[.]com/'
    and not starts_with(p.quikr_source, 'https://' || lower(cfg.shop_domain) || '/')));

create or replace function public.hommio_apply_shopify_catalog_sync(
  p_customer_id bigint, p_shop text, p_run_id uuid, p_connection_updated_at timestamptz, p_products jsonb
) returns boolean language plpgsql security definer set search_path = '' as $$
declare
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

  -- Retain the last actual source URL when Shopify confirms an Online Store withdrawal.
  select coalesce(jsonb_agg(item), '[]'::jsonb) into listed_products
  from jsonb_array_elements(p_products) item
  where not exists (
    select from public.hommio_product p
    where item->>'status' = 'active' and item->'url' = 'null'::jsonb
      and p.customer_id = p_customer_id and p.channel = 'dtc' and p.external_id = item->>'external_id'
      and starts_with(p.quikr_source, 'https://' || p_shop || '/') and p.shopify_source_fields->>'url' is not null
  );

  if not public.hommio_apply_shopify_catalog_rows(p_customer_id, p_shop, p_run_id, p_connection_updated_at, listed_products) then
    return false;
  end if;
  -- Complete active/draft snapshots also cover Shopify imports predating quikr_source.
  with incoming as materialized (select item->>'external_id' as id from jsonb_array_elements(listed_products) item)
  update public.hommio_product p set status = 'archived', catalog_saved_at = clock_timestamp()
    where p.customer_id = p_customer_id and p.channel = 'dtc' and p.status is distinct from 'archived'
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
$$;
