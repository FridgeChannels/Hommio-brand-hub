-- Save and discovery use the same tenant-scoped product eligibility.
create function public.hommio_for_you_selectable_collections(p_customer bigint, p_shop text, p_groups jsonb)
returns jsonb language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', g.entry->>'id', 'title', g.entry->>'title') order by g.position), '[]'::jsonb)
  from public.customer_shopify_config shop
  cross join lateral jsonb_array_elements(p_groups) with ordinality g(entry, position)
  where shop.customer_id = p_customer and shop.status = 'active' and lower(shop.shop_domain) = p_shop
    and g.entry->>'id' ~ '^gid://shopify/Collection/[0-9]+$'
    and nullif(btrim(g.entry->>'title'), '') is not null
    and g.entry->>'title' !~* '\(Mock\)[[:space:]]*$'
    and exists (
      select from jsonb_array_elements_text(g.entry->'productIds') item(gid)
      join public.hommio_product p on p.customer_id = shop.customer_id and p.channel = 'dtc'
        and p.external_id = item.gid and starts_with(p.quikr_source, 'https://' || p_shop || '/')
        and p.status is distinct from 'draft' and p.status is distinct from 'archived' and p.status is distinct from 'unlisted'
    );
$$;

create function public.hommio_read_dtc_collection_picker(p_customer bigint)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'connected', shop.customer_id is not null,
    'revision', s.revision,
    'selectedId', case when exists (
      select from jsonb_array_elements(available.options) option(entry) where option.entry->>'id' = current_choice.id
    ) then current_choice.id end,
    'collections', available.options
  )
  from (values (p_customer)) brand(id)
  left join public.customer_shopify_config shop on shop.customer_id = brand.id and shop.status = 'active'
  left join public.hommio_dtc_collection_settings s on s.customer_id = brand.id and s.shop_domain = lower(shop.shop_domain)
  cross join lateral (select public.hommio_for_you_selectable_collections(brand.id, s.shop_domain, s.groups) as options) available
  left join lateral (
    select entry->>'id' as id
    from jsonb_array_elements(s.groups) with ordinality choices(entry, position)
    where s.enabled and entry->'enabled' = 'true'::jsonb order by position limit 1
  ) current_choice on true;
$$;

revoke all on function public.hommio_for_you_selectable_collections(bigint,text,jsonb),
  public.hommio_read_dtc_collection_picker(bigint) from public, anon, authenticated;
grant execute on function public.hommio_for_you_selectable_collections(bigint,text,jsonb),
  public.hommio_read_dtc_collection_picker(bigint) to service_role;

create or replace function public.hommio_choose_dtc_collection(
  p_customer bigint, p_collection text, p_revision uuid,
  p_snapshot jsonb default null, p_shop text default null, p_connection_updated_at timestamptz default null
) returns jsonb language plpgsql set search_path = '' as $$
declare
  active_shop text;
  binding_updated_at timestamptz;
  saved public.hommio_dtc_collection_settings%rowtype;
  selected jsonb;
  remaining jsonb;
begin
  if p_collection is null or p_collection !~ '^gid://shopify/Collection/[0-9]+$' then
    raise exception 'Choose one Shopify collection.' using errcode = '22023';
  end if;
  select lower(shop.shop_domain), shop.updated_at into active_shop, binding_updated_at
    from public.customer_shopify_config shop
    where shop.customer_id = p_customer and shop.status = 'active' for update;
  if not found then raise exception 'Connect Shopify to choose a collection.' using errcode = '22023'; end if;
  if p_snapshot is not null and (p_shop is distinct from active_shop or
      p_connection_updated_at is distinct from binding_updated_at) then
    raise exception 'The Shopify connection changed.' using errcode = '40001';
  end if;

  select * into saved from public.hommio_dtc_collection_settings s
    where s.customer_id = p_customer and s.shop_domain = active_shop;
  if saved.revision is distinct from p_revision then
    raise exception 'The collection selection changed.' using errcode = '40001';
  end if;

  if p_snapshot is null then
    select entry into selected from jsonb_array_elements(saved.groups) items(entry)
      where entry->>'id' = p_collection and entry->>'title' is not null;
    if not found then raise exception 'Read this collection from Shopify first.' using errcode = 'P0002'; end if;
  else
    if p_snapshot->>'id' is distinct from p_collection or nullif(btrim(p_snapshot->>'title'), '') is null
        or jsonb_typeof(p_snapshot->'productIds') is distinct from 'array' then
      raise exception 'Shopify collection snapshot is invalid.' using errcode = '22023';
    end if;
    selected := p_snapshot;
  end if;

  if public.hommio_for_you_selectable_collections(p_customer, active_shop, jsonb_build_array(selected)) = '[]'::jsonb then
    raise exception 'This collection has no products available for For You.' using errcode = '23514';
  end if;
  select coalesce(jsonb_agg(entry || '{"enabled":false}'::jsonb order by position), '[]'::jsonb) into remaining
    from (select entry, position from jsonb_array_elements(saved.groups) with ordinality items(entry, position)
      where entry->>'id' <> p_collection order by position limit 19) others;
  perform public.hommio_save_dtc_collections(p_customer, active_shop, binding_updated_at,
    jsonb_build_array((selected - 'label') || '{"enabled":true}'::jsonb) || remaining, p_revision);
  return public.hommio_read_dtc_collection_picker(p_customer);
end;
$$;

create or replace function public.hommio_read_for_you_collection_groups(p_customer bigint)
returns jsonb language sql stable set search_path = '' as $$
  with selected as materialized (
    select s.customer_id, s.shop_domain, shop.customer_id is not null as connected, choice.entry
    from public.hommio_dtc_collection_settings s
    left join public.customer_shopify_config shop on shop.customer_id = s.customer_id and shop.status = 'active'
      and lower(shop.shop_domain) = s.shop_domain
    left join lateral (
      select entry from jsonb_array_elements(s.groups) with ordinality groups(entry, position)
      where entry->'enabled' = 'true'::jsonb order by position limit 1
    ) choice on true
    where s.customer_id = p_customer and s.enabled
  )
  select jsonb_build_array(jsonb_build_object('id', s.entry->>'id', 'title', s.entry->>'title', 'products', coalesce(members.products, '[]'::jsonb)))
  from selected s
  cross join lateral (
    select jsonb_agg(jsonb_build_object(
      'id', p.id, 'title', p.title, 'price', p.price, 'imageUrl', p.image_url, 'url', p.url, 'packSize', p.shopify_pack_size
    ) order by member.position) as products
    from jsonb_array_elements_text(s.entry->'productIds') with ordinality member(gid, position)
    join public.hommio_product p on p.external_id = member.gid and p.customer_id = s.customer_id and p.channel = 'dtc'
      and starts_with(p.quikr_source, 'https://' || s.shop_domain || '/')
      and p.status is distinct from 'draft' and p.status is distinct from 'archived' and p.status is distinct from 'unlisted'
    where s.connected and nullif(btrim(s.entry->>'title'), '') is not null
      and s.entry->>'title' !~* '\(Mock\)[[:space:]]*$'
  ) members;
$$;

notify pgrst, 'reload schema';
