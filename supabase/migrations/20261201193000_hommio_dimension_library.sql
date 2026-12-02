-- One dimension library. Campaign and Survey read the same rows.
-- requires decides when a brand can see a row. Do not apply this file unless asked.

alter table public.hommio_dimension_def
  add column if not exists requires text not null default 'always';

alter table public.hommio_dimension_def
  drop constraint if exists hommio_dimension_def_requires_check;

alter table public.hommio_dimension_def
  add constraint hommio_dimension_def_requires_check
  check (requires in ('always', 'shopify_and_toki', 'klaviyo'));

update public.hommio_dimension_def
set filterable = false
where key in ('device', 'visited', 'product_click', 'visit_time', 'hommio_action', 'survey_answer');

insert into public.hommio_dimension_def (key, label, channels, grain, filterable, requires) values
  ('membership_tier', 'Membership tier', array['dtc'], 'sn', true, 'shopify_and_toki')
on conflict (key) do update
set label = excluded.label,
    channels = excluded.channels,
    filterable = excluded.filterable,
    requires = excluded.requires;
