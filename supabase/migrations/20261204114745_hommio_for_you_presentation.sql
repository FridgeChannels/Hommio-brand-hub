-- For You reads the same saved identity as Brand identity. Keep tracking settings server-side.
create function public.hommio_for_you_presentation(p_customer bigint,p_channel text)
returns jsonb language sql stable set search_path='' as $$
 with identity as (
   select p.brand_name,p.primary_color,p.secondary_color from public.customer c join public.magnet_brand_param p on
     (c.status=3 and p.customer_id=c.id) or (c.status=1 and p.magnet_sn in ('DA9V3EG9QG','E2V5TQGYE8')
       and exists(select from public.magnet m where (m.customer_id,m.id)=(c.id,p.magnet_id)))
   where c.id=p_customer order by p.id limit 1
 ), shop as (
   select storefront_origin,storefront_shop_domain from public.hommio_channel_content where customer_id=p_customer and channel='dtc'
 )
 select jsonb_build_object(
   'appearance',(select jsonb_strip_nulls(jsonb_build_object('name',nullif(btrim(brand_name),''),'primaryColor',primary_color,'secondaryColor',secondary_color)) from identity),
   'storefront',(select jsonb_build_object('origin',storefront_origin,'domain',storefront_shop_domain) from shop where p_channel='dtc' and storefront_shop_domain is not null),
   'dtcTag',(select tag from public.hommio_tracking where customer_id=p_customer and channel='dtc'),
   'amazonTag',(select tag from public.hommio_tracking where customer_id=p_customer and channel='amazon'),
   'amazonOffers',case when p_channel='amazon' then public.hommio_amazon_catalog_offers(p_customer) end,
   'shopOrigins',jsonb_build_array((select storefront_origin from shop),(select 'https://'||storefront_shop_domain from shop),
       (select 'https://'||shop_domain from public.customer_shopify_config where customer_id=p_customer and status='active'))
 )
$$;
create function public.hommio_profile_for_you_read(p_customer bigint,p_channel text,p_box uuid,p_facts jsonb,p_at timestamptz,p_draft jsonb)
returns jsonb language sql stable set search_path='' as $$
 select public.hommio_profile_preview(p_customer,p_channel,p_box,p_facts,p_at,p_draft) ||
   jsonb_build_object('presentation', public.hommio_for_you_presentation(p_customer,p_channel))
$$;
revoke all on function public.hommio_for_you_presentation(bigint,text),public.hommio_profile_for_you_read(bigint,text,uuid,jsonb,timestamptz,jsonb) from public,anon,authenticated;
grant execute on function public.hommio_for_you_presentation(bigint,text),public.hommio_profile_for_you_read(bigint,text,uuid,jsonb,timestamptz,jsonb) to service_role;
