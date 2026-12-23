-- Brand identity owns the public name. Legacy artwork may still be read for an unset identity.
create function public.hommio_brand_display_name(p_customer bigint)
returns text language sql stable security invoker set search_path='' as $$
  select coalesce((select nullif(btrim(s.brand_name),'') from public.hommio_brand_setting s
    where s.customer_id=p_customer),'Brand')
$$;
revoke all on function public.hommio_brand_display_name(bigint) from public,anon,authenticated;
grant execute on function public.hommio_brand_display_name(bigint) to service_role;

create or replace function public.hommio_brand_appearance(p_customer bigint)
returns jsonb language sql stable security invoker set search_path='' as $$
  with appearance as (
    select coalesce(
      (select jsonb_strip_nulls(jsonb_build_object('name',s.brand_name,'logoUrl',s.brand_logo_url,
         'wordmarkUrl',s.brand_wordmark_url,'primaryColor',s.primary_color,'secondaryColor',s.secondary_color))
       from public.hommio_brand_setting s where s.customer_id=p_customer and s.brand_name is not null),
      (select nullif(jsonb_strip_nulls(jsonb_build_object(
         'logoUrl',case when p.brand_logo ~* '^https://[^[:space:]/@]+([/?#][^[:space:]]*)?$' then p.brand_logo end,
         'wordmarkUrl',case when p.brand_wordmark_url ~* '^https://[^[:space:]/@]+([/?#][^[:space:]]*)?$' then p.brand_wordmark_url end,
         'primaryColor',p.primary_color,'secondaryColor',p.secondary_color)), '{}'::jsonb)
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

-- Registered and preview card identity.
create or replace function public.hommio_card_context(p_sn text)
returns table(customer_id bigint,sn text,box_id uuid,channel text,brand text)
language sql stable set search_path='' as $$
  select c.customer_id,c.sn,c.box_id,k.channel,public.hommio_brand_display_name(t.id)
  from public.hommio_card c
  join public.hommio_box b on (b.id,b.customer_id)=(c.box_id,c.customer_id)
  join public.hommio_order_channel k on (k.order_id,k.customer_id)=(b.order_id,b.customer_id)
  join public.customer t on t.id=c.customer_id
  where c.sn=p_sn and exists(select from public.magnet m where m.sn=c.sn and m.customer_id=c.customer_id)
  union all
  select c.customer_id,c.sn,c.box_id,c.preview_channel,public.hommio_brand_display_name(t.id)
  from public.hommio_card c join public.customer t on t.id=c.customer_id
  where c.sn=p_sn and c.preview_channel is not null
$$;

notify pgrst,'reload schema';
