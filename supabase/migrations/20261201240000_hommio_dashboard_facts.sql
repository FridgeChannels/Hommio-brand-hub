-- Dashboard facts.
-- Behavior counts stay on hommio_event.
-- A guessed repurchase household is computed from those events and is not stored here.
-- Attribution money is a brand-and-channel total. It is not tied to a card.

create index if not exists hommio_event_metric_idx
  on public.hommio_event (customer_id, channel, name, occurred_at);

create table if not exists public.hommio_attribution_report (
  id uuid primary key default gen_random_uuid(),
  customer_id bigint not null references public.customer (id),
  channel text not null,
  source text not null,
  period_start date not null,
  period_end date not null,
  currency text not null,
  attributed_revenue numeric(14, 2) not null,
  attributed_orders integer,
  imported_at timestamptz not null default now(),
  constraint hommio_attribution_report_channel_check check (channel in ('dtc', 'amazon')),
  constraint hommio_attribution_report_source_check check (source in ('shopify', 'amazon_attribution')),
  constraint hommio_attribution_report_source_channel_check check (
    (source = 'shopify' and channel = 'dtc')
    or (source = 'amazon_attribution' and channel = 'amazon')
  ),
  constraint hommio_attribution_report_period_check check (period_end >= period_start),
  constraint hommio_attribution_report_revenue_check check (attributed_revenue >= 0),
  constraint hommio_attribution_report_orders_check check (attributed_orders is null or attributed_orders >= 0),
  unique (customer_id, channel, source, period_start, period_end)
);

alter table public.hommio_metric_def
  add column if not exists basis text not null default 'event';

alter table public.hommio_metric_def
  drop constraint if exists hommio_metric_def_basis_check;

alter table public.hommio_metric_def
  add constraint hommio_metric_def_basis_check
  check (basis in ('event', 'estimate', 'report'));

update public.hommio_metric_def
  set basis = 'estimate'
  where key in ('revenue_household', 'repurchase_rate');

update public.hommio_metric_def
  set basis = 'report'
  where key in ('cumulative_revenue', 'verified_attributed_sales', 'revenue_report');
