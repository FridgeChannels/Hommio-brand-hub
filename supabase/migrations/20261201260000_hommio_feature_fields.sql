-- Fields the brand console already edits, which were missing from the tables.
-- Product columns follow the DTC Shopify and Amazon catalog shapes.
-- Survey repeat_days, question options, and a submission id group one sitting.

alter table public.hommio_product
  add column if not exists handle text,
  add column if not exists product_type text,
  add column if not exists vendor text,
  add column if not exists status text,
  add column if not exists image_url text,
  add column if not exists price text,
  add column if not exists asin text,
  add column if not exists brand text,
  add column if not exists product_types text[] not null default '{}',
  add column if not exists classifications text[] not null default '{}';

alter table public.hommio_survey
  add column if not exists repeat_days integer not null default 0;

alter table public.hommio_survey
  drop constraint if exists hommio_survey_repeat_days_check;

alter table public.hommio_survey
  add constraint hommio_survey_repeat_days_check check (repeat_days >= 0);

alter table public.hommio_survey_question
  add column if not exists options text[] not null default '{}';

alter table public.hommio_survey_response
  add column if not exists submission_id uuid;

create index if not exists hommio_survey_response_submission_idx
  on public.hommio_survey_response (survey_id, submission_id);
