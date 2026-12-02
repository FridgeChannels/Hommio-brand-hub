-- 品牌后台定稿后的库表。
-- 箱规按品牌默认，一笔订单允许多种箱规。维度、活动内容类型、指标都用数据行，不写死在检查约束里。

alter table public.hommio_box drop constraint if exists hommio_box_capacity_check;
alter table public.hommio_box
  add constraint hommio_box_capacity_check check (capacity > 0);

create table if not exists public.hommio_brand_setting (
  customer_id bigint primary key references public.customer (id),
  default_box_capacity integer not null default 1000,
  constraint hommio_brand_setting_capacity_check check (default_box_capacity > 0)
);

create table if not exists public.hommio_order_channel (
  order_id bigint not null,
  customer_id bigint not null,
  channel text not null,
  primary key (order_id, customer_id),
  constraint hommio_order_channel_channel_check check (channel in ('dtc', 'amazon')),
  constraint hommio_order_channel_order_fkey
    foreign key (order_id, customer_id)
    references public."order" (id, customer_id)
);

create table if not exists public.hommio_order_design (
  order_id bigint not null,
  customer_id bigint not null,
  side text not null,
  image_url text not null,
  locked_at timestamptz,
  primary key (order_id, customer_id, side),
  constraint hommio_order_design_side_check check (side in ('front', 'back')),
  constraint hommio_order_design_order_fkey
    foreign key (order_id, customer_id)
    references public."order" (id, customer_id)
);

create table if not exists public.hommio_dimension_def (
  key text primary key,
  label text not null,
  channels text[] not null,
  grain text not null,
  filterable boolean not null default true,
  value_type text not null default 'text',
  constraint hommio_dimension_def_grain_check check (grain in ('sn', 'box', 'customer'))
);

create table if not exists public.hommio_dimension_value (
  id uuid primary key default gen_random_uuid(),
  customer_id bigint not null references public.customer (id),
  sn text not null,
  dimension_key text not null references public.hommio_dimension_def (key),
  value text not null,
  observed_at timestamptz not null default now()
);

create index if not exists hommio_dimension_value_sn_idx
  on public.hommio_dimension_value (customer_id, sn, dimension_key);

create table if not exists public.hommio_event (
  id uuid primary key default gen_random_uuid(),
  customer_id bigint not null references public.customer (id),
  sn text,
  channel text not null,
  name text not null,
  occurred_at timestamptz not null,
  properties jsonb not null default '{}'::jsonb,
  constraint hommio_event_channel_check check (channel in ('dtc', 'amazon'))
);

create table if not exists public.hommio_metric_def (
  key text primary key,
  label text not null,
  board text not null,
  channels text[] not null
);

create table if not exists public.hommio_dashboard_layout (
  customer_id bigint not null references public.customer (id),
  channel text not null,
  metric_key text not null references public.hommio_metric_def (key),
  position integer not null,
  primary key (customer_id, channel, metric_key),
  constraint hommio_dashboard_layout_channel_check check (channel in ('dtc', 'amazon'))
);

create table if not exists public.hommio_action_def (
  key text primary key,
  label text not null,
  active boolean not null default true
);

create table if not exists public.hommio_brand_action (
  customer_id bigint not null references public.customer (id),
  action_key text not null references public.hommio_action_def (key),
  points integer,
  cap integer,
  primary key (customer_id, action_key)
);

create table if not exists public.hommio_action_report (
  id uuid primary key default gen_random_uuid(),
  customer_id bigint not null references public.customer (id),
  sn text not null,
  action_key text not null references public.hommio_action_def (key),
  reported_at timestamptz not null default now()
);

create table if not exists public.hommio_point_ledger (
  id uuid primary key default gen_random_uuid(),
  customer_id bigint not null references public.customer (id),
  sn text not null,
  action_key text not null references public.hommio_action_def (key),
  points integer not null,
  created_at timestamptz not null default now()
);

create table if not exists public.hommio_store_promotion (
  id uuid primary key default gen_random_uuid(),
  customer_id bigint not null references public.customer (id),
  channel text not null,
  title text not null,
  url text not null,
  enabled boolean not null default true,
  constraint hommio_store_promotion_channel_check check (channel in ('dtc', 'amazon'))
);

create table if not exists public.hommio_audience_rule (
  id uuid primary key default gen_random_uuid(),
  customer_id bigint not null references public.customer (id),
  owner_type text not null,
  owner_id uuid not null,
  kind text not null,
  box_id uuid,
  dimension_key text references public.hommio_dimension_def (key),
  operator text not null default 'eq',
  value text,
  constraint hommio_audience_rule_owner_check check (owner_type in ('campaign', 'survey')),
  constraint hommio_audience_rule_kind_check check (kind in ('batch', 'dimension'))
);

create table if not exists public.hommio_content_block (
  id uuid primary key default gen_random_uuid(),
  customer_id bigint not null references public.customer (id),
  owner_type text not null,
  owner_id uuid not null,
  block_type text not null,
  payload jsonb not null,
  sort integer not null default 0,
  constraint hommio_content_block_owner_check check (owner_type in ('campaign', 'default'))
);

create table if not exists public.hommio_campaign (
  id uuid primary key default gen_random_uuid(),
  customer_id bigint not null references public.customer (id),
  channel text not null,
  name text not null,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  status text not null default 'draft',
  constraint hommio_campaign_channel_check check (channel in ('dtc', 'amazon')),
  constraint hommio_campaign_status_check check (status in ('draft', 'published'))
);

create table if not exists public.hommio_survey (
  id uuid primary key default gen_random_uuid(),
  customer_id bigint not null references public.customer (id),
  channel text not null,
  title text not null,
  starts_at timestamptz,
  ends_at timestamptz,
  constraint hommio_survey_channel_check check (channel in ('dtc', 'amazon'))
);

create table if not exists public.hommio_survey_question (
  id uuid primary key default gen_random_uuid(),
  survey_id uuid not null references public.hommio_survey (id) on delete cascade,
  prompt text not null,
  required boolean not null default false,
  position integer not null default 0
);

create table if not exists public.hommio_survey_response (
  id uuid primary key default gen_random_uuid(),
  survey_id uuid not null references public.hommio_survey (id) on delete cascade,
  question_id uuid not null references public.hommio_survey_question (id) on delete cascade,
  sn text not null,
  answer text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.hommio_recipe (
  id uuid primary key default gen_random_uuid(),
  customer_id bigint references public.customer (id),
  owner text not null,
  title text not null,
  body text not null,
  constraint hommio_recipe_owner_check check (owner in ('hommio', 'brand'))
);

create table if not exists public.hommio_pairing (
  id uuid primary key default gen_random_uuid(),
  customer_id bigint references public.customer (id),
  owner text not null,
  ingredient_name text not null,
  recipe_id uuid not null references public.hommio_recipe (id) on delete cascade,
  constraint hommio_pairing_owner_check check (owner in ('hommio', 'brand'))
);

create table if not exists public.hommio_list_item (
  id uuid primary key default gen_random_uuid(),
  customer_id bigint not null references public.customer (id),
  sn text not null,
  label text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.hommio_quikr_document (
  customer_id bigint primary key references public.customer (id),
  body text not null,
  updated_at timestamptz not null default now()
);

create table if not exists public.hommio_quikr_link (
  id uuid primary key default gen_random_uuid(),
  customer_id bigint not null references public.customer (id),
  channel text not null,
  purpose text not null,
  title text not null,
  url text not null,
  constraint hommio_quikr_link_channel_check check (channel in ('dtc', 'amazon'))
);

create table if not exists public.hommio_tracking (
  customer_id bigint not null references public.customer (id),
  channel text not null,
  tag text not null,
  primary key (customer_id, channel),
  constraint hommio_tracking_channel_check check (channel in ('dtc', 'amazon'))
);

create table if not exists public.hommio_product (
  id uuid primary key default gen_random_uuid(),
  customer_id bigint not null references public.customer (id),
  channel text not null,
  external_id text not null,
  title text not null,
  tags text[] not null default '{}',
  url text,
  unique (customer_id, channel, external_id),
  constraint hommio_product_channel_check check (channel in ('dtc', 'amazon'))
);

create table if not exists public.hommio_community_post (
  id uuid primary key default gen_random_uuid(),
  customer_id bigint not null references public.customer (id),
  channel text not null,
  origin text not null,
  author text,
  body text,
  image_url text,
  commentary text,
  source_url text,
  preview_url text,
  product_url text,
  published_at timestamptz,
  constraint hommio_community_post_channel_check check (channel in ('dtc', 'amazon')),
  constraint hommio_community_post_origin_check check (origin in ('official', 'unofficial'))
);

insert into public.hommio_dimension_def (key, label, channels, grain) values
  ('batch', 'Batch', array['dtc', 'amazon'], 'box'),
  ('shopping_ingredient', 'Shopping list ingredient', array['dtc', 'amazon'], 'sn'),
  ('survey_answer', 'Survey answer', array['dtc', 'amazon'], 'sn'),
  ('city', 'City', array['dtc', 'amazon'], 'sn'),
  ('device', 'Device', array['dtc', 'amazon'], 'sn'),
  ('visited', 'Visited', array['dtc', 'amazon'], 'sn'),
  ('product_click', 'Product click', array['dtc', 'amazon'], 'sn'),
  ('visit_time', 'Visit time', array['dtc', 'amazon'], 'sn'),
  ('hommio_action', 'Hommio action', array['dtc', 'amazon'], 'sn')
on conflict (key) do nothing;

insert into public.hommio_action_def (key, label) values
  ('open_card', 'Open card'),
  ('complete_survey', 'Complete survey'),
  ('add_shopping_item', 'Add shopping list item'),
  ('click_recommended_product', 'Click recommended product'),
  ('claim_coupon', 'Claim coupon')
on conflict (key) do nothing;

insert into public.hommio_metric_def (key, label, board, channels) values
  ('active_household', 'Active Household', 'overview', array['dtc', 'amazon']),
  ('revenue_household', 'Revenue Household', 'overview', array['dtc', 'amazon']),
  ('cumulative_revenue', 'Cumulative revenue', 'overview', array['dtc', 'amazon']),
  ('product_impressions', 'Product impressions', 'conversion', array['dtc', 'amazon']),
  ('recommendation_clicks', 'Recommendation clicks', 'conversion', array['dtc', 'amazon']),
  ('dtc_jump', 'DTC jump', 'conversion', array['dtc']),
  ('amazon_jump', 'Amazon jump', 'conversion', array['amazon']),
  ('product_ranking', 'Product ranking', 'conversion', array['dtc', 'amazon']),
  ('search_volume', 'Search volume', 'quikr', array['dtc', 'amazon']),
  ('top_search_terms', 'Top search terms', 'quikr', array['dtc', 'amazon']),
  ('no_result_searches', 'No-result searches', 'quikr', array['dtc', 'amazon']),
  ('search_hit_rate', 'Search hit rate', 'quikr', array['dtc', 'amazon']),
  ('search_jump_rate', 'Search jump rate', 'quikr', array['dtc', 'amazon']),
  ('tool_usage', 'Tool usage', 'utility', array['dtc', 'amazon']),
  ('survey_completion', 'Survey completion', 'utility', array['dtc', 'amazon']),
  ('survey_results', 'Survey results', 'utility', array['dtc', 'amazon']),
  ('synced_posts', 'Synced posts', 'belonging', array['dtc', 'amazon']),
  ('related_product_clicks', 'Related product clicks', 'belonging', array['dtc', 'amazon']),
  ('points_issued', 'Points issued', 'rewards', array['dtc']),
  ('points_action_completion', 'Points action completion', 'rewards', array['dtc']),
  ('coupon_funnel', 'Coupon funnel', 'rewards', array['dtc']),
  ('verified_attributed_sales', 'Verified attributed sales', 'business', array['dtc', 'amazon']),
  ('repurchase_rate', 'Repurchase rate', 'business', array['dtc', 'amazon']),
  ('revenue_report', 'Revenue report', 'business', array['dtc', 'amazon'])
on conflict (key) do nothing;
