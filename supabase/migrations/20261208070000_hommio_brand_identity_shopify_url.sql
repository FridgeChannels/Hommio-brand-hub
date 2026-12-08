-- Public brand links follow the current Shopify authorization. Keep the old
-- website values as history and retain the existing appearance RPC contract.
create or replace function public.hommio_brand_appearance(p_customer bigint)
returns jsonb language sql stable security invoker set search_path='' as $$
  with appearance as (
    select coalesce(
      (select jsonb_strip_nulls(jsonb_build_object('name',s.brand_name,'logoUrl',s.brand_logo_url,
         'wordmarkUrl',s.brand_wordmark_url,'primaryColor',s.primary_color,'secondaryColor',s.secondary_color))
       from public.hommio_brand_setting s where s.customer_id=p_customer and s.brand_name is not null),
      (select jsonb_strip_nulls(jsonb_build_object('name',nullif(btrim(p.brand_name),''),
         'logoUrl',case when p.brand_logo ~* '^https://[^[:space:]/@]+([/?#][^[:space:]]*)?$' then p.brand_logo end,
         'wordmarkUrl',case when p.brand_wordmark_url ~* '^https://[^[:space:]/@]+([/?#][^[:space:]]*)?$' then p.brand_wordmark_url end,
         'primaryColor',p.primary_color,'secondaryColor',p.secondary_color))
       from public.customer c join public.magnet_brand_param p on
         (c.status=3 and p.customer_id=c.id) or (c.status=1 and p.magnet_sn in ('DA9V3EG9QG','E2V5TQGYE8')
           and exists(select from public.magnet m where (m.customer_id,m.id)=(c.id,p.magnet_id)))
       where c.id=p_customer order by p.id limit 1)
    ) as value
  ), shop as (
    select 'https://'||lower(shop_domain)||'/' as url
    from public.customer_shopify_config
    where customer_id=p_customer and status='active' and shop_domain ~* '^[a-z0-9][a-z0-9-]*\.myshopify\.com$'
  )
  select case when shop.url is null then appearance.value
    else coalesce(appearance.value,'{}'::jsonb)||jsonb_build_object('websiteUrl',shop.url) end
  from appearance left join shop on true
$$;
