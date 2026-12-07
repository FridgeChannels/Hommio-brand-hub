alter table public.hommio_product
  add column shopify_rating numeric check (shopify_rating between 1 and 5),
  add column shopify_rating_count integer check (shopify_rating_count > 0);

alter table public.hommio_product_list
  add column shopify_rule text check (shopify_rule is null or (channel = 'dtc' and shopify_rule in ('recommended', 'price', 'rating')));

create view public.hommio_dtc_featured_candidates with (security_invoker = true) as
  select p.customer_id, p.id, p.title, coalesce(p.image_url ~* '^https://[^/[:space:]]+', false) as has_image,
    case when p.price ~ '^[0-9]+([.][0-9]+)?$' then p.price::numeric end as price,
    case when p.shopify_rating_count >= 5 then p.shopify_rating end as rating,
    p.shopify_rating_count as rating_count
  from public.hommio_product p
  join public.customer_shopify_config shop on shop.customer_id = p.customer_id and shop.status = 'active'
  where p.channel = 'dtc' and p.external_id ~ '^gid://shopify/Product/[0-9]+$'
    and starts_with(p.quikr_source, 'https://' || lower(shop.shop_domain) || '/')
    and p.status is distinct from 'draft' and p.status is distinct from 'archived' and p.status is distinct from 'unlisted';

create function public.hommio_read_dtc_featured(p_customer bigint)
returns jsonb language sql stable set search_path = '' as $$
  with rule as (
    select (select shopify_rule from public.hommio_product_list where customer_id = p_customer and channel = 'dtc') as saved,
      exists(select from public.hommio_dtc_featured_candidates where customer_id = p_customer and rating is not null) as rated
  )
  select jsonb_build_object(
    'rule', coalesce(saved, 'recommended'), 'configured', saved is not null, 'ratingAvailable', rated,
    'effectiveRule', case when saved = 'rating' and not rated then 'recommended' else coalesce(saved, 'recommended') end
  ) from rule;
$$;

create function public.hommio_save_dtc_featured_rule(p_customer bigint, p_rule text default null)
returns jsonb language plpgsql set search_path = '' as $$
declare
  chosen text;
  products uuid[];
begin
  if p_rule is not null and p_rule not in ('recommended', 'price', 'rating') then
    raise exception 'Choose a featured product rule.' using errcode = '22023';
  end if;
  -- Lock the brand's publication row so a catalog refresh respects a concurrent rule change.
  insert into public.hommio_product_list(customer_id, channel) values(p_customer, 'dtc')
  on conflict (customer_id, channel) do update set channel = excluded.channel
  returning coalesce(p_rule, shopify_rule, 'recommended') into chosen;

  if p_rule = 'rating' and not exists (
    select from public.hommio_dtc_featured_candidates where customer_id = p_customer and rating is not null
  ) then
    raise exception 'No products have enough reviews to sort by ratings.' using errcode = '22023';
  end if;

  select array(select id from public.hommio_dtc_featured_candidates where customer_id = p_customer
    order by case when chosen = 'price' then price end asc nulls last,
      case when chosen = 'rating' then rating end desc nulls last,
      case when chosen = 'rating' and rating is not null then rating_count end desc nulls last,
      has_image desc nulls last, lower(title), id limit 5) into products;

  perform public.hommio_publish_products(p_customer, 'dtc', products);
  update public.hommio_product_list set shopify_rule = chosen where customer_id = p_customer and channel = 'dtc';
  return public.hommio_read_dtc_featured(p_customer);
end;
$$;

create function public.hommio_refresh_dtc_featured_catalog(p_customer bigint, p_products jsonb)
returns void language plpgsql set search_path = '' as $$
begin
  update public.hommio_product p
    set shopify_rating = (item->>'shopify_rating')::numeric, shopify_rating_count = (item->>'shopify_rating_count')::integer
    from jsonb_array_elements(p_products) item
    join public.customer_shopify_config shop on shop.customer_id = p_customer and shop.status = 'active'
    where p.customer_id = p_customer and p.channel = 'dtc' and p.external_id = item->>'external_id'
      and p.status = 'active' and item ? 'shopify_rating'
      and starts_with(p.quikr_source, 'https://' || lower(shop.shop_domain) || '/')
      and p.quikr_source = item->>'quikr_source'
      and (p.shopify_rating, p.shopify_rating_count) is distinct from
        ((item->>'shopify_rating')::numeric, (item->>'shopify_rating_count')::integer);
  perform public.hommio_save_dtc_featured_rule(p_customer);
end;
$$;

-- Extend the existing catalog transaction without changing its lease or managed-field rules.
alter function public.hommio_apply_shopify_catalog_sync(bigint, text, uuid, timestamptz, jsonb)
  rename to hommio_apply_shopify_catalog_rows;
revoke all on function public.hommio_apply_shopify_catalog_rows(bigint, text, uuid, timestamptz, jsonb) from public, anon, authenticated, service_role;

create function public.hommio_apply_shopify_catalog_sync(
  p_customer_id bigint, p_shop text, p_run_id uuid, p_connection_updated_at timestamptz, p_products jsonb
) returns boolean language plpgsql security definer set search_path = '' as $$
declare
  archived integer;
begin
  if not public.hommio_apply_shopify_catalog_rows(p_customer_id, p_shop, p_run_id, p_connection_updated_at, p_products) then
    return false;
  end if;
  -- The validated daily feed includes active and draft products. A previously synced
  -- item absent from the complete feed is no longer on display for this store.
  with incoming as materialized (select item->>'external_id' as id from jsonb_array_elements(p_products) item)
  update public.hommio_product p set status = 'archived', catalog_saved_at = clock_timestamp()
    where p.customer_id = p_customer_id and p.channel = 'dtc' and p.status is distinct from 'archived'
      and p.external_id ~ '^gid://shopify/Product/[0-9]+$' and starts_with(p.quikr_source, 'https://' || p_shop || '/')
      and not exists (select from incoming where incoming.id = p.external_id);
  get diagnostics archived = row_count;
  if archived > 0 then
    update public.hommio_shopify_catalog_sync set removed = removed + archived
      where customer_id = p_customer_id and shop_domain = p_shop;
  end if;
  perform public.hommio_refresh_dtc_featured_catalog(p_customer_id, p_products);
  return true;
end;
$$;

revoke all on public.hommio_dtc_featured_candidates from public, anon, authenticated;
grant select on public.hommio_dtc_featured_candidates to service_role;
revoke all on function public.hommio_read_dtc_featured(bigint), public.hommio_save_dtc_featured_rule(bigint, text),
  public.hommio_refresh_dtc_featured_catalog(bigint, jsonb),
  public.hommio_apply_shopify_catalog_sync(bigint, text, uuid, timestamptz, jsonb) from public, anon, authenticated;
grant execute on function public.hommio_read_dtc_featured(bigint), public.hommio_save_dtc_featured_rule(bigint, text),
  public.hommio_refresh_dtc_featured_catalog(bigint, jsonb),
  public.hommio_apply_shopify_catalog_sync(bigint, text, uuid, timestamptz, jsonb) to service_role;

do $$
declare
  brand bigint;
begin
  for brand in select distinct customer_id from public.hommio_dtc_featured_candidates p
    where not exists(select from public.hommio_product_list_item item where item.customer_id = p.customer_id and item.channel = 'dtc')
  loop
    perform public.hommio_save_dtc_featured_rule(brand);
  end loop;
end;
$$;
