-- H02-S design fixture. One local, already source-linked Banner, one subject.
-- Input is the scoped adapter's normalized read model, not an upstream payload.
-- seq orders reconciled source observations, never client timestamps or page order.
-- audience_results contains fresh, person-specific results from the H02-S audience gate.
with args as (select $1::jsonb as p),
release as (
  select p, p->>'scope_key' as scope_key, (p->>'approved_seq')::bigint as approved_seq,
         (p->>'source_head')::bigint as head, (p->>'at')::timestamptz as at,
         (p->>'valid_until')::timestamptz as valid_until
  from args
),
observations as (
  select distinct s.seq, s.archived, s.audience_id
  from release r
  cross join lateral jsonb_to_recordset(r.p->'observations')
    as s(scope_key text, seq bigint, archived boolean, audience_id text)
  where s.scope_key = r.scope_key and s.seq between r.approved_seq and r.head
),
required_audiences as (
  select p->>'approved_audience' as id from release
  union
  select audience_id from observations
),
decision as (
  select r.at, r.valid_until,
    case
      when not coalesce((p->>'local_active')::boolean,false) then 'local_inactive'
      when exists (select from observations where archived) then 'archived_since_approval'
      when (p->>'source_usable')::boolean is not true or valid_until is null or at is null
        or at >= valid_until or (p->>'history_reconciled')::boolean is not true
        or not exists (select from observations where seq = head and archived is false)
        or not exists (select from observations where seq = approved_seq and audience_id = p->>'approved_audience')
        or exists (select from observations group by seq having count(*) > 1)
        then 'source_unverified'
      when (p->>'approved_creative_usable')::boolean is not true then 'creative_unusable'
      when (p->>'local_eligibility')::boolean is not true then 'local_ineligible'
      when exists (select from required_audiences
                   where id is null or (p->'audience_results'->>id) is distinct from 'yes')
        then 'audience_not_proven'
      else 'eligible'
    end as reason
  from release r
)
select reason, case when reason='eligible' then least(valid_until, at + interval '60 seconds') end as display_until
from decision;
