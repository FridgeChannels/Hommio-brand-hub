-- Saved guide entries. A match reads this list and does not rebuild it.
alter table public.hommio_quikr_document
  add column if not exists entries jsonb not null default '[]'::jsonb;
