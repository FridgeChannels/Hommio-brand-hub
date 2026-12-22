-- A feature is available only when the current brand/channel has a visible post.
-- The shared view already enforces authorization, publication and review rules.
create function public.hommio_community_available(p_customer bigint, p_channel text)
returns boolean language sql stable security invoker set search_path = '' as $$
  select exists (
    select from public.hommio_visible_community_post p
    where (p.customer_id, p.channel) = (p_customer, p_channel)
  );
$$;
revoke all on function public.hommio_community_available(bigint,text) from public, anon, authenticated;
grant execute on function public.hommio_community_available(bigint,text) to service_role;

-- Return the current registered card and its DTC page data in one request.
create or replace function public.hommio_card_home_read(p_sn text)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('card', to_jsonb(c), 'communityAvailable', public.hommio_community_available(c.customer_id,c.channel)) || case
    when c.channel = 'dtc' and not (c.toki and c.tier_targeted) then
      jsonb_build_object(
        'home', public.hommio_storefront_home(c.sn),
        'presentation', public.hommio_for_you_presentation(c.customer_id, c.channel),
        'hasReadyCoupon', case when not c.toki then exists (
          select from public.hommio_card registered
          join public.fc_coupon_assignment a on a.magnet_id = registered.magnet_id and a.customer_id = registered.customer_id
          join public.fc_coupon_campaign p on p.campaign_id = a.campaign_id and p.customer_id = a.customer_id
          join public.fc_coupon_code t on t.coupon_code_id = a.coupon_code_id and t.customer_id = a.customer_id and t.campaign_id = a.campaign_id
          where registered.customer_id = c.customer_id and registered.sn = c.sn
            and p.status = 'active' and (p.starts_at is null or p.starts_at <= now()) and (p.ends_at is null or p.ends_at > now())
            and (t.status = 'assigned' or (t.usage_mode = 'shared' and t.status = 'available'))
            and (t.expires_at is null or t.expires_at > now())
            and not exists (select from public.fc_coupon_redemption r where r.assignment_id = a.assignment_id and r.customer_id = c.customer_id)
        ) end
      )
    else '{}'::jsonb
  end
  from public.hommio_card_program_context(p_sn) c;
$$;

-- Include appearance in the existing list read, without reading campaign or outbound settings.
create or replace function public.hommio_card_shopping_list(p_sn text)
returns jsonb
language sql stable security invoker set search_path='' as $$
  select case when c.channel = 'dtc' then jsonb_build_object(
    'sn', c.sn,
    'brand', coalesce(brand.appearance->>'name', c.brand),
    'appearance', brand.appearance,
    'channel', c.channel,
    'communityAvailable', public.hommio_community_available(c.customer_id,c.channel),
    'outboundPolicy', 1,
    'detailsDeferred', true,
    'kitchenVersion', 1,
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', i.id, 'label', i.label, 'purchased', i.purchased, 'revision', i.revision, 'kitchen', i.kitchen
      ) order by i.created_at, i.id)
      from public.hommio_list_item i
      where (i.customer_id, i.sn) = (c.customer_id, c.sn)
    ), '[]'::jsonb)
  ) else jsonb_build_object('channel', c.channel) end
  from public.hommio_card_context(p_sn) c
  left join lateral (select public.hommio_brand_appearance(c.customer_id) as appearance
    where c.channel = 'dtc' offset 0) brand on true
$$;

-- Read the published wallet and saved Toki shop readiness in one database call.
create or replace function public.hommio_card_wallet_read(p_sn text)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('card', to_jsonb(c), 'communityAvailable', public.hommio_community_available(c.customer_id,c.channel)) || case
    when c.channel = 'dtc' then
      jsonb_build_object(case when c.toki then 'tokiWallet' else 'wallet' end, jsonb_build_object(
        'tokiReady', case when c.toki then public.hommio_toki_earning_shop(c.customer_id) is not null end,
        'points', case when not c.toki then (select coalesce(sum(l.points), 0) from public.hommio_point_ledger l
          where l.customer_id = c.customer_id and l.sn = c.sn) end,
        'offers', case when c.toki then '[]'::jsonb else (select coalesce(jsonb_agg(to_jsonb(o)), '[]'::jsonb)
          from public.hommio_card_coupon_offers(c.customer_id, c.sn) o) end,
        'shop', (select jsonb_build_object('shop_domain', s.shop_domain, 'shopify_shop_id', s.shopify_shop_id)
          from public.customer_shopify_config s where s.customer_id = c.customer_id and s.status = 'active'),
        'outbound', public.hommio_for_you_presentation(c.customer_id, c.channel),
        'assignments', (select coalesce(jsonb_agg(jsonb_build_object(
          'assignment_id', a.assignment_id, 'campaign_id', a.campaign_id,
          'campaign', jsonb_build_object('name', p.name, 'status', p.status, 'starts_at', p.starts_at,
            'ends_at', p.ends_at, 'shopify_discount_node_id', p.shopify_discount_node_id),
          'ticket', jsonb_build_object('campaign_id', t.campaign_id, 'code', t.code,
            'status', t.status, 'usage_mode', t.usage_mode, 'expires_at', t.expires_at),
          'redemptions', (select coalesce(jsonb_agg(jsonb_build_object('assignment_id', r.assignment_id)), '[]'::jsonb)
            from public.fc_coupon_redemption r where r.assignment_id = a.assignment_id and r.customer_id = c.customer_id)
        ) order by a.assignment_id), '[]'::jsonb)
          from public.hommio_card registered
          join public.fc_coupon_assignment a on a.magnet_id = registered.magnet_id and a.customer_id = registered.customer_id
          join public.fc_coupon_campaign p on p.campaign_id = a.campaign_id and p.customer_id = a.customer_id
          join public.fc_coupon_code t on t.coupon_code_id = a.coupon_code_id and t.customer_id = a.customer_id
          where registered.customer_id = c.customer_id and registered.sn = c.sn)
      ))
    else '{}'::jsonb
  end
  from public.hommio_card_program_context(p_sn) c;
$$;



create or replace function public.hommio_card_quikr_menu(p_sn text)
returns jsonb language sql stable security invoker set search_path='' as $$
  with ctx as materialized (
    select c.*,public.hommio_brand_appearance(c.customer_id) as appearance from public.hommio_card_context(p_sn) c
  )
  select jsonb_build_object('brand',coalesce(c.appearance->>'name',c.brand),'appearance',c.appearance,'channel',c.channel,'communityAvailable',public.hommio_community_available(c.customer_id,c.channel),'rows',coalesce((
    select jsonb_agg(jsonb_build_object('shortcut',l.shortcut,'title',l.title))
    from public.hommio_quikr_link l where (l.customer_id,l.channel)=(c.customer_id,c.channel) and l.shortcut is not null
  ),'[]'::jsonb)) from ctx c
$$;

revoke all on function public.hommio_card_home_read(text), public.hommio_card_wallet_read(text),
  public.hommio_card_shopping_list(text), public.hommio_card_quikr_menu(text) from public, anon, authenticated;
grant execute on function public.hommio_card_home_read(text), public.hommio_card_wallet_read(text),
  public.hommio_card_shopping_list(text), public.hommio_card_quikr_menu(text) to service_role;

notify pgrst, 'reload schema';
