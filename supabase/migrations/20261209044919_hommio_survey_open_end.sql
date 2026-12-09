-- NULL ends_at leaves a survey open after its start. Update the existing
-- routines in place so their privileges, locks, and other eligibility rules remain intact.
do $migration$
declare
  patch record;
  routine regprocedure;
  definition text;
begin
  for patch in
    select * from (values
      ('hommio_change_survey(bigint,text,text,uuid,integer,jsonb)',
       'when existing.starts_at is null or existing.ends_at is null then', 'when existing.starts_at is null then'),
      ('hommio_change_survey(bigint,text,text,uuid,integer,jsonb)',
       'chosen.starts_at is null or chosen.ends_at is null or chosen.ends_at<=greatest(chosen.starts_at,checked_at)',
       'chosen.starts_at is null or (chosen.ends_at is not null and chosen.ends_at<=greatest(chosen.starts_at,checked_at))'),
      ('hommio_change_survey(bigint,text,text,uuid,integer,jsonb)',
       'Choose a valid start time and a future end time.',
       'Choose a valid start time. If you set an end time, it must be in the future and after the start.'),
      ('hommio_profile_surveys(bigint,uuid,jsonb,timestamptz)',
       'when s.starts_at is null or s.ends_at is null then', 'when s.starts_at is null then'),
      ('hommio_change_campaign_config(bigint,text,text,uuid,integer,jsonb)',
       's.starts_at is not null and s.ends_at>checked_at',
       's.starts_at is not null and (s.ends_at is null or s.ends_at>checked_at)')
    ) as patches(signature, old_sql, new_sql)
    union all
    select signature, 'now() between s.starts_at and s.ends_at',
      's.starts_at<=now() and (s.ends_at is null or now()<=s.ends_at)'
    from (values ('hommio_earn_surveys(text,uuid)'), ('hommio_toki_earn_surveys(text,uuid,text,text)'),
      ('hommio_submit_campaign_survey(bigint,text,text,uuid,uuid,uuid,text,bigint,jsonb)'),
      ('hommio_card_audience_needs(bigint,text,text)')) as delivery(signature)
    union all
    select signature, '(s.lifecycle_state is null or now()<s.ends_at)',
      '(s.ends_at is null or s.lifecycle_state is null or now()<s.ends_at)'
    from (values ('hommio_earn_surveys(text,uuid)'), ('hommio_toki_earn_surveys(text,uuid,text,text)')) as wallet(signature)
  loop
    routine := pg_catalog.to_regprocedure('public.' || patch.signature);
    if routine is null then
      raise exception 'Missing prerequisite routine: %', patch.signature;
    end if;
    definition := pg_catalog.pg_get_functiondef(routine);
    if strpos(definition, patch.new_sql) > 0 then
      continue;
    end if;
    if strpos(definition, patch.old_sql) = 0 then
      raise exception 'Unexpected survey schedule in %', patch.signature;
    end if;
    execute replace(definition, patch.old_sql, patch.new_sql);
  end loop;
end;
$migration$;
