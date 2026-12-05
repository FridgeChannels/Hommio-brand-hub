-- Return the current registered card and its DTC page data in one request.
create function public.hommio_card_home_read(p_sn text)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('card', to_jsonb(c)) || case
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

create function public.hommio_card_wallet_read(p_sn text)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('card', to_jsonb(c)) || case
    when c.channel = 'dtc' and not c.toki then
      jsonb_build_object('wallet', jsonb_build_object(
        'points', (select coalesce(sum(l.points), 0) from public.hommio_point_ledger l
          where l.customer_id = c.customer_id and l.sn = c.sn),
        'offers', (select coalesce(jsonb_agg(to_jsonb(o)), '[]'::jsonb)
          from public.hommio_card_coupon_offers(c.customer_id, c.sn) o),
        'shop', (select jsonb_build_object('shop_domain', s.shop_domain, 'shopify_shop_id', s.shopify_shop_id)
          from public.customer_shopify_config s where s.customer_id = c.customer_id and s.status = 'active'),
        'logoUrl', (select s.wallet_logo_url from public.hommio_brand_setting s where s.customer_id = c.customer_id),
        'shopUrl', (select s.wallet_shop_url from public.hommio_brand_setting s where s.customer_id = c.customer_id),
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

revoke all on function public.hommio_card_home_read(text), public.hommio_card_wallet_read(text) from public, anon, authenticated;
grant execute on function public.hommio_card_home_read(text), public.hommio_card_wallet_read(text) to service_role;
