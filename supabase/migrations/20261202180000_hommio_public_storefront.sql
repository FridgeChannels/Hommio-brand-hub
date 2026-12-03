-- Public storefront configuration is separate from Shopify Admin and customer OAuth.
alter table public.hommio_channel_content
  add column storefront_shop_domain text,
  add column storefront_origin text,
  add constraint hommio_channel_public_storefront check (
    (storefront_shop_domain is null and storefront_origin is null) or
    (channel = 'dtc' and storefront_shop_domain is not null and storefront_origin is not null and
     storefront_shop_domain ~ '^[a-z0-9][a-z0-9-]*[.]myshopify[.]com$' and
     storefront_origin ~ '^https://[a-z0-9][a-z0-9.-]*[a-z0-9]$')
  );

create function public.hommio_storefront_home(p_sn text)
returns jsonb language sql stable set search_path='' as $$
  with home as materialized (select public.hommio_home(p_sn) as model)
  select home.model || jsonb_build_object('storefront', (
    select jsonb_build_object('domain', cfg.storefront_shop_domain, 'origin', cfg.storefront_origin)
    from public.hommio_card c
    join public.hommio_channel_content cfg on cfg.customer_id=c.customer_id and cfg.channel='dtc'
    where c.sn=p_sn and home.model->>'channel'='dtc' and cfg.storefront_shop_domain is not null
  )) from home
$$;
revoke all on function public.hommio_storefront_home(text) from public, anon, authenticated;
grant execute on function public.hommio_storefront_home(text) to service_role;
