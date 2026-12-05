alter table public.hommio_campaign_banner_asset
  add column consumer_webp_base64 text
  check (consumer_webp_base64 is null or
    (channel = 'dtc' and char_length(consumer_webp_base64) between 24 and 81920));

comment on column public.hommio_campaign_banner_asset.consumer_webp_base64 is
  'Complete mobile WebP for the first campaign image on a DTC card, encoded as base64.';

create function public.hommio_card_home_with_hero(p_sn text)
returns jsonb language sql stable set search_path = '' as $$
  with card_home as materialized (
    select public.hommio_card_home_read(p_sn) as payload
  )
  select case when asset.consumer_webp_base64 is null then payload
    else payload || jsonb_build_object('heroWebp', asset.consumer_webp_base64)
  end
  from card_home
  left join public.hommio_campaign_banner_asset asset on
    payload #>> '{card,channel}' = 'dtc'
    and asset.customer_id = (payload #>> '{card,customer_id}')::bigint
    and asset.channel = 'dtc'
    and asset.image_url = payload #>> '{home,banners,0,imageUrl}'
$$;

revoke all on function public.hommio_card_home_with_hero(text) from public, anon, authenticated;
grant execute on function public.hommio_card_home_with_hero(text) to service_role;
