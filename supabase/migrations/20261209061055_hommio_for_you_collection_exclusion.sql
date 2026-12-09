create table public.hommio_dtc_collection_exclusion (
  customer_id bigint not null references public.customer(id) on delete cascade,
  shop_domain text not null check (shop_domain ~ '^[a-z0-9][a-z0-9-]*[.]myshopify[.]com$'),
  collection_id text not null check (collection_id ~ '^gid://shopify/Collection/[0-9]+$'),
  primary key (customer_id, shop_domain, collection_id)
);

alter table public.hommio_dtc_collection_exclusion enable row level security;
revoke all on public.hommio_dtc_collection_exclusion from public, anon, authenticated;
grant select on public.hommio_dtc_collection_exclusion to service_role;

create or replace function public.hommio_for_you_selectable_collections(p_customer bigint, p_shop text, p_groups jsonb)
returns jsonb language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', g.entry->>'id', 'title', g.entry->>'title') order by g.position), '[]'::jsonb)
  from public.customer_shopify_config shop
  cross join lateral jsonb_array_elements(p_groups) with ordinality g(entry, position)
  where shop.customer_id = p_customer and shop.status = 'active' and lower(shop.shop_domain) = p_shop
    and g.entry->>'id' ~ '^gid://shopify/Collection/[0-9]+$'
    and nullif(btrim(g.entry->>'title'), '') is not null
    and g.entry->>'title' !~* '\(Mock\)[[:space:]]*$'
    and not exists (
      select from public.hommio_dtc_collection_exclusion x
      where (x.customer_id,x.shop_domain,x.collection_id)=(p_customer,p_shop,g.entry->>'id')
    )
    and exists (
      select from jsonb_array_elements_text(g.entry->'productIds') item(gid)
      join public.hommio_product p on p.customer_id = shop.customer_id and p.channel = 'dtc'
        and p.external_id = item.gid and starts_with(p.quikr_source, 'https://' || p_shop || '/')
        and p.status is distinct from 'draft' and p.status is distinct from 'archived' and p.status is distinct from 'unlisted'
    );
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
      and not exists (
        select from public.hommio_dtc_collection_exclusion x
        where (x.customer_id,x.shop_domain,x.collection_id)=(s.customer_id,s.shop_domain,s.entry->>'id')
      )
  ) members;
$$;

notify pgrst, 'reload schema';
