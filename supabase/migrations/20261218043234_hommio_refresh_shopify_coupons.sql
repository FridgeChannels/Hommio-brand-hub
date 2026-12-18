-- Manual Shopify refresh never imports a new coupon or changes its claim policy.
create function public.hommio_refresh_shopify_coupons(p_customer_id bigint, p_coupons jsonb)
returns void
language sql
security invoker
set search_path = ''
as $$
  with matched as materialized (
    select c.id, c.external_id, c.campaign_id, d.starts_at, d.ends_at, d.status, d.display,
           case when d.status = 'active' then 'active' else 'paused' end as issuer_status
    from jsonb_to_recordset(p_coupons) as d(
      coupon_id uuid, external_id text, starts_at timestamptz, ends_at timestamptz, status text, display jsonb
    )
    join public.hommio_coupon c on c.customer_id = p_customer_id and c.id = d.coupon_id
      and c.channel = 'dtc' and c.source = 'shopify' and c.external_id = d.external_id
    where d.external_id ~ '^gid://shopify/Discount(Code)?Node/[0-9]+$' and d.status is not null
    order by c.id for update of c
  ), catalog as (
    update public.hommio_coupon c
       set starts_at = m.starts_at, ends_at = m.ends_at, status = m.status, synced_at = now()
      from matched m
     where c.customer_id = p_customer_id and c.id = m.id
       and (c.starts_at,c.ends_at,c.status) is distinct from (m.starts_at,m.ends_at,m.status)
  ), issuers as (
    update public.fc_coupon_campaign f
       set starts_at = m.starts_at, ends_at = m.ends_at, status = m.issuer_status, updated_at = now()
      from matched m
     where f.customer_id = p_customer_id and f.shopify_discount_node_id = m.external_id
       and (f.campaign_id = m.campaign_id or m.campaign_id is null)
       and (f.starts_at,f.ends_at,f.status) is distinct from (m.starts_at,m.ends_at,m.issuer_status)
  )
  insert into public.hommio_shopify_coupon_display as saved(coupon_id,customer_id,display)
  select id,p_customer_id,display from matched where display is not null
  on conflict (coupon_id) do update set display = excluded.display
    where saved.customer_id = p_customer_id and saved.display is distinct from excluded.display;
$$;

revoke all on function public.hommio_refresh_shopify_coupons(bigint,jsonb) from public, anon, authenticated;
grant execute on function public.hommio_refresh_shopify_coupons(bigint,jsonb) to service_role;
