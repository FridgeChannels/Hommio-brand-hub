create table public.hommio_shopify_coupon_display (
  coupon_id uuid primary key references public.hommio_coupon(id) on delete cascade,
  customer_id bigint not null references public.customer(id),
  display jsonb not null check (jsonb_typeof(display) = 'object')
);

create index hommio_shopify_coupon_display_customer_idx on public.hommio_shopify_coupon_display(customer_id);
alter table public.hommio_shopify_coupon_display enable row level security;
revoke all on public.hommio_shopify_coupon_display from public, anon, authenticated;
grant select, insert, update on public.hommio_shopify_coupon_display to service_role;

create function public.hommio_import_shopify_coupons(p_customer_id bigint, p_coupons jsonb)
returns integer
language plpgsql
set search_path = ''
as $$
declare
  imported integer;
begin
  insert into public.hommio_coupon (customer_id, channel, source, external_id, title, campaign_id, starts_at, ends_at, status, enabled)
  select p_customer_id, 'dtc', 'shopify', c.external_id, c.title, c.campaign_id, c.starts_at, c.ends_at, c.status, false
  from jsonb_to_recordset(p_coupons) as c(external_id text, title text, campaign_id uuid, starts_at timestamptz, ends_at timestamptz, status text)
  join public.fc_coupon_campaign issuer on issuer.campaign_id = c.campaign_id and issuer.customer_id = p_customer_id
    and issuer.shopify_discount_node_id = c.external_id
  on conflict (customer_id, source, external_id) do nothing;
  get diagnostics imported = row_count;

  insert into public.hommio_shopify_coupon_display (coupon_id, customer_id, display)
  select coupon.id, p_customer_id, c.shopify_display
  from jsonb_to_recordset(p_coupons) as c(external_id text, campaign_id uuid, shopify_display jsonb)
  join public.fc_coupon_campaign issuer on issuer.campaign_id = c.campaign_id and issuer.customer_id = p_customer_id
    and issuer.shopify_discount_node_id = c.external_id
  join public.hommio_coupon coupon on coupon.customer_id = p_customer_id and coupon.channel = 'dtc'
    and coupon.source = 'shopify' and coupon.external_id = c.external_id
  where c.shopify_display is not null
  on conflict (coupon_id) do nothing;

  return imported;
end;
$$;

revoke all on function public.hommio_import_shopify_coupons(bigint, jsonb) from public, anon, authenticated;
grant execute on function public.hommio_import_shopify_coupons(bigint, jsonb) to service_role;
