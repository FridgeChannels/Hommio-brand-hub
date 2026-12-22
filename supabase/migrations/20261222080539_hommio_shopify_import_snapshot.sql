-- Saved Shopify candidates, their display and connection state in one read.
-- Only the legacy display fallback needs individual code values.
create index if not exists idx_fc_coupon_code_shopify_preview
  on public.fc_coupon_code (customer_id, campaign_id, coupon_code_id)
  where shopify_redeem_code_id is not null;

create index if not exists idx_hommio_coupon_shopify_campaign
  on public.hommio_coupon (customer_id, campaign_id, external_id desc, id desc)
  where channel = 'dtc' and source = 'shopify';

create function public.hommio_shopify_import_snapshot(p_customer bigint)
returns jsonb language plpgsql stable security invoker set search_path = '' as $$
declare
  shopify_bound boolean;
  toki_bound boolean;
  candidate_rows jsonb := '[]'::jsonb;
begin
  select exists(select 1 from public.customer_shopify_config s
    where s.customer_id = p_customer and s.status = 'active' and s.access_token_ref is not null
      and s.shop_domain ~ '[^[:space:]]'),
    exists(select 1 from public.hommio_integration i
      where i.customer_id = p_customer and i.provider = 'toki' and i.status = 'ready'
        and i.secret_ref ~ '[^[:space:]]')
    into shopify_bound, toki_bound;

  if not toki_bound then
    select coalesce(jsonb_agg(jsonb_build_object(
      'campaign', to_jsonb(c) || jsonb_build_object('synced_codes', legacy.codes),
      'coupon', case when h.id is not null then jsonb_build_object(
        'status', h.status, 'startsAt', h.starts_at, 'endsAt', h.ends_at) end,
      'display', d.display
    ) order by c.created_at desc, c.campaign_id), '[]'::jsonb)
    into candidate_rows
    from public.fc_coupon_campaign c
    left join lateral (
      -- Preserve the saved external-ID match first, then the legacy campaign association.
      select h.id, h.status, h.starts_at, h.ends_at
      from public.hommio_coupon h
      where h.customer_id = p_customer and h.channel = 'dtc' and h.source = 'shopify'
        and (h.external_id = c.shopify_discount_node_id or h.campaign_id = c.campaign_id)
      order by (h.external_id = c.shopify_discount_node_id) desc, h.external_id desc, h.id desc
      limit 1
    ) h on true
    left join public.hommio_shopify_coupon_display d
      on d.customer_id = p_customer and d.coupon_id = h.id
    left join lateral (
      select coalesce(jsonb_agg(jsonb_build_object('code', preview.code)
        order by preview.coupon_code_id), '[]'::jsonb) as codes
      from (
        select k.coupon_code_id, k.code from public.fc_coupon_code k
        where d.coupon_id is null and c.discount_type is not null
          and k.customer_id = p_customer and k.campaign_id = c.campaign_id
          and k.shopify_redeem_code_id is not null
        order by k.coupon_code_id
        limit 3
      ) preview
    ) legacy on true
    where c.customer_id = p_customer and c.shopify_discount_node_id is not null;
  end if;

  return jsonb_build_object('shopifyBound', shopify_bound, 'tokiBound', toki_bound, 'rows', candidate_rows);
end;
$$;

revoke all on function public.hommio_shopify_import_snapshot(bigint) from public, anon, authenticated;
grant execute on function public.hommio_shopify_import_snapshot(bigint) to service_role;
notify pgrst, 'reload schema';
