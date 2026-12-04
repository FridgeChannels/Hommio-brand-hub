create table public.hommio_shopify_privacy_request (
  app_client_id text not null check (char_length(app_client_id) between 1 and 200),
  shop_id text not null check (shop_id ~ '^[1-9][0-9]{0,19}$'),
  shop_domain text not null check (shop_domain ~ '^[a-z0-9][a-z0-9-]{0,62}\.myshopify\.com$'),
  topic text not null check (topic in ('customers/data_request', 'customers/redact', 'shop/redact')),
  event_id text not null check (event_id ~ '^[a-zA-Z0-9_-]{1,128}$'),
  shopify_request_id text check (shopify_request_id ~ '^[1-9][0-9]{0,19}$'),
  subject_customer_id text check (subject_customer_id ~ '^[1-9][0-9]{0,19}$'),
  subject_email text check (char_length(subject_email) between 3 and 254),
  order_ids text[] not null default '{}',
  status text not null default 'pending'
    check (status in ('pending', 'needs_review', 'retention_hold', 'fulfilled', 'no_app_data')),
  received_at timestamptz not null default now(),
  customer_id bigint,
  installation_reference text,
  ownership_verified_at timestamptz,
  resolution_reference text,
  resolved_at timestamptz,
  primary key (app_client_id, shop_id, topic, event_id),
  constraint hommio_shopify_privacy_subject_minimal check (
    (subject_customer_id is null or subject_email is null)
    and (topic = 'customers/data_request') = (shopify_request_id is not null)
    and (topic <> 'shop/redact' or
      (subject_customer_id is null and subject_email is null and cardinality(order_ids) = 0))
  ),
  constraint hommio_shopify_privacy_verified_owner check (
    (customer_id is null and installation_reference is null and ownership_verified_at is null)
    or (customer_id is not null and char_length(btrim(installation_reference)) > 0
      and installation_reference is not null and ownership_verified_at is not null)
  ),
  constraint hommio_shopify_privacy_resolution check (
    (status in ('fulfilled', 'no_app_data') and resolution_reference is not null and resolved_at is not null
      and (status = 'no_app_data' or ownership_verified_at is not null)
      and subject_customer_id is null and subject_email is null and cardinality(order_ids) = 0)
    or (status in ('pending', 'needs_review', 'retention_hold') and resolved_at is null
      and (topic = 'shop/redact' or subject_customer_id is not null or subject_email is not null))
  )
);

create index hommio_shopify_privacy_open_by_time
  on public.hommio_shopify_privacy_request (received_at)
  where status in ('pending', 'needs_review', 'retention_hold');

alter table public.hommio_shopify_privacy_request enable row level security;
revoke all on public.hommio_shopify_privacy_request from public, anon, authenticated;
grant select, insert, update, delete on public.hommio_shopify_privacy_request to service_role;
