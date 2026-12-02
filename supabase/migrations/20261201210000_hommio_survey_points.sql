-- Each survey keeps its own points and ceiling. Amazon rows stay null.
-- The survey page still keeps surveys in memory. These columns are the table side.

alter table public.hommio_survey
  add column if not exists points integer,
  add column if not exists max_points integer;

alter table public.hommio_survey
  drop constraint if exists hommio_survey_points_check;

alter table public.hommio_survey
  add constraint hommio_survey_points_check
  check (
    (points is null or points >= 0)
    and (max_points is null or max_points >= 0)
    and (channel <> 'amazon' or (points is null and max_points is null))
  );
