-- Actions page: a point ceiling, and a separate reward for each membership tier.
-- cap stays the survey completion count. Do not apply this file unless asked.

alter table public.hommio_brand_action
  add column if not exists enabled boolean not null default false,
  add column if not exists max_points integer;

comment on column public.hommio_brand_action.points is 'Points for everyone, once per completion.';
comment on column public.hommio_brand_action.cap is 'Survey completion count. The Actions page uses max_points.';
comment on column public.hommio_brand_action.max_points is 'Most points one card can earn from the everyone row.';
comment on column public.hommio_brand_action.enabled is 'The brand turned this action on.';

create table if not exists public.hommio_action_tier_reward (
  customer_id bigint not null,
  action_key text not null,
  tier text not null,
  points integer not null,
  max_points integer not null,
  primary key (customer_id, action_key, tier),
  foreign key (customer_id, action_key)
    references public.hommio_brand_action (customer_id, action_key)
);

comment on table public.hommio_action_tier_reward is 'A membership tier reward. People without this tier use hommio_brand_action.';
