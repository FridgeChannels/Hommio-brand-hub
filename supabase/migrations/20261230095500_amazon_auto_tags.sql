alter table public.hommio_amazon_ads_source
  add column seller_id text,
  add column publisher_id text,
  add column tag_template text,
  add constraint hommio_ads_template_fields check (
    (seller_id is null and publisher_id is null and tag_template is null) or
    (seller_id is not null and publisher_id is not null and tag_template is not null
     and campaign ~ '^HOMMIO_[0-9a-f]{32}$')
  );
create unique index hommio_ads_one_active_seller on public.hommio_amazon_ads_source(customer_id,market,seller_id)
  where tag_template is not null and secret_ref is not null and next_poll is not null;

-- Read only active, same-market seller assignments. Never return client or Vault credentials.
create function public.hommio_amazon_auto_tags(p_customer bigint)
returns jsonb language sql stable security invoker set search_path='' as $$
  select coalesce(jsonb_agg(distinct jsonb_build_object(
    'market',s.market,'seller',s.seller_id,'campaign',s.campaign,
    'publisher',s.publisher_id,'template',s.tag_template,'store',a.storefront_url
  )), '[]'::jsonb)
  from public.hommio_amazon_ads_source s join public.reorder_selling_account a
    on (a.customer_id,a.seller_id)=(s.customer_id,s.seller_id)
      and s.market=case when a.marketplace_code='GB' then 'UK' else a.marketplace_code end
  where s.customer_id=p_customer and a.status='active' and s.tag_template is not null
    and s.secret_ref is not null and s.next_poll is not null
$$;
revoke all on function public.hommio_amazon_auto_tags(bigint) from public,anon,authenticated;
grant execute on function public.hommio_amazon_auto_tags(bigint) to service_role;

create or replace function public.hommio_for_you_presentation(p_customer bigint,p_channel text)
returns jsonb language sql stable security invoker set search_path='' as $$
 with shop as (
   select storefront_origin,storefront_shop_domain from public.hommio_channel_content where customer_id=p_customer and channel='dtc'
 )
 select jsonb_build_object(
   'appearance',public.hommio_brand_appearance(p_customer),
   'storefront',(select jsonb_build_object('origin',storefront_origin,'domain',storefront_shop_domain) from shop where p_channel='dtc' and storefront_shop_domain is not null),
   'dtcTag',(select tag from public.hommio_tracking where customer_id=p_customer and channel='dtc'),
   'amazonTag',(select tag from public.hommio_tracking where customer_id=p_customer and channel='amazon'),
   'amazonOffers',case when p_channel='amazon' then public.hommio_amazon_catalog_offers(p_customer) end,
   'amazonAutoTags',case when p_channel='amazon' then public.hommio_amazon_auto_tags(p_customer) end,
   'shopOrigins',jsonb_build_array((select storefront_origin from shop),(select 'https://'||storefront_shop_domain from shop),
       (select 'https://'||shop_domain from public.customer_shopify_config where customer_id=p_customer and status='active'))
 )
$$;
