alter table public.hommio_attribution_report
  add column if not exists sample boolean not null default false;
