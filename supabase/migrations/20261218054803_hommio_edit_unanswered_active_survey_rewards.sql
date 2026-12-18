-- The first submission freezes the reward, including for surveys already live.
-- The existing save transaction and submission writers share the brand lock.
create or replace function public.hommio_survey_reward_state(s public.hommio_survey, at_time timestamptz)
returns table(phase text, editable boolean) language sql stable set search_path='' as $$
  with lifecycle as (
    select case
      when s.lifecycle_state='draft' then 'Draft'
      when s.ends_at<=at_time then 'Ended'
      when s.lifecycle_state='paused' then 'Paused'
      when s.starts_at is null then 'Unscheduled'
      when s.starts_at>at_time then 'Upcoming'
      else 'Active'
    end as phase
  )
  select phase, phase in ('Draft','Paused','Unscheduled','Upcoming','Active')
    and not exists(select from public.hommio_survey_response r where r.survey_id=s.id)
    and not exists(select from public.hommio_campaign_survey_completion c
      where (c.survey_id,c.customer_id,c.channel)=(s.id,s.customer_id,s.channel))
  from lifecycle;
$$;
