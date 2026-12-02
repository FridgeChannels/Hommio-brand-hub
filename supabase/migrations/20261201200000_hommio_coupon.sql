-- Coupon list, Amazon ASINs, and unlock rows. Not a second code pool.
-- DTC codes stay on fc_coupon_campaign / fc_coupon_code.

create table if not exists public.hommio_coupon (
  id uuid primary key default gen_random_uuid(),
  customer_id bigint not null references public.customer (id),
  channel text not null,
  source text not null,
  external_id text not null,
  title text not null,
  status text,
  starts_at timestamptz,
  ends_at timestamptz,
  schedule text,
  enabled boolean,
  claim_limit integer,
  campaign_id uuid references public.fc_coupon_campaign (campaign_id),
  synced_at timestamptz not null default now(),
  constraint hommio_coupon_channel_check check (channel in ('dtc', 'amazon')),
  constraint hommio_coupon_source_check check (source in ('shopify', 'toki', 'amazon')),
  constraint hommio_coupon_source_channel_check check (
    (source = 'amazon' and channel = 'amazon')
    or (source in ('shopify', 'toki') and channel = 'dtc')
  ),
  constraint hommio_coupon_shopify_settings_check check (
    source = 'shopify' or (enabled is null and claim_limit is null)
  ),
  constraint hommio_coupon_claim_limit_check check (claim_limit is null or claim_limit >= 0),
  unique (customer_id, source, external_id)
);

create table if not exists public.hommio_coupon_asin (
  coupon_id uuid not null references public.hommio_coupon (id) on delete cascade,
  asin text not null,
  primary key (coupon_id, asin)
);

create table if not exists public.hommio_coupon_unlock (
  coupon_id uuid not null references public.hommio_coupon (id) on delete cascade,
  condition_key text not null,
  audience text not null,
  points integer not null,
  writable boolean not null default true,
  primary key (coupon_id, condition_key, audience),
  constraint hommio_coupon_unlock_points_check check (points >= 0),
  constraint hommio_coupon_unlock_key_check check (condition_key <> '' and audience <> '')
);
