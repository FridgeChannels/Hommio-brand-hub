-- Phase 0 evidence contract. SELECTs over synthetic adapter input (no writes or network).
-- Q1: Candidate dispatch. The worker still needs an atomic lease and a final preflight.
with x as (select * from jsonb_to_record($1::jsonb) as r(
  live_click boolean,attributable boolean,export_use boolean,route_on boolean,write_ok boolean,
  first_party boolean,identity_same boolean,request_frozen boolean,accepted boolean,verified boolean,
  conflict boolean,lease_free boolean,due boolean,retryable boolean,within_budget boolean))
select case
  when conflict is true then 'review'
  when accepted is true or verified is true then 'no_post'
  when (live_click and attributable and export_use and route_on and write_ok
        and first_party and identity_same and request_frozen) is not true then 'blocked'
  when (not accepted and not verified and not conflict and lease_free and due and retryable and within_budget) is true then 'claim'
  else 'hold'
end as result from x;

-- Q2: Verify one bounded GET search. Duplicated pages with the same provider ID count once.
with q as (select $1::jsonb as p),
e as (select p, p->'expected' as k from q),
matches as (
  select event->>'id' as remote_id,
    ((event->>'profile' = k->>'profile') and (event->>'metric' = k->>'metric')
     and (case when pg_input_is_valid(event->>'occurred','timestamptz') and pg_input_is_valid(k->>'occurred','timestamptz')
               then (event->>'occurred')::timestamptz = date_trunc('second',(k->>'occurred')::timestamptz) else false end)
     and (event->'properties'->>'hommio_publication_ref' = k->>'publication')
     and (event->'properties'->>'hommio_placement' = k->>'placement')
     and (event->'properties'->>'hommio_origin' = k->>'origin')
     and nullif(event->>'id','') is not null) is true as correct
  from e cross join lateral jsonb_array_elements(case when jsonb_typeof(p->'events')='array' then p->'events' else '[]'::jsonb end) as items(event)
  where event->'properties'->>'hommio_event_ref' = k->>'ref'
)
select case
  when (p->>'read_allowed')::boolean is not true then 'unavailable'
  when (p->>'attempted')::boolean is not true or (p->>'scope_ok')::boolean is not true
    or (p->>'read_account' = k->>'account' and p->>'profile_filter' = k->>'profile') is not true
    or exists (select from unnest(array['account','profile','metric','ref','publication','placement','origin','occurred']) as f(key)
               where nullif(k->>key,'') is null) then 'unproven'
  when exists (select from matches where not correct) or (select count(distinct remote_id) from matches)>1 then 'conflict'
  when (p->>'complete')::boolean is not true or jsonb_typeof(p->'events') is distinct from 'array' then 'incomplete'
  when exists (select from matches where correct) then 'match'
  else 'unseen' end as result from e;

-- Q3: Summarize retained positive receipts and the latest read. Negative reads never fabricate or erase a 202.
with q as (select $1::jsonb as p)
select case
  when p->>'lookup'='conflict' or (p->>'conflict_open')::boolean is true then 'review'
  when p->>'lookup'='match' or (p->>'verified_before')::boolean is true then 'verified'
  when (p->>'accepted')::boolean is true and p->>'lookup'='unavailable' then 'accepted_unreadable'
  when (p->>'accepted')::boolean is true and (p->>'verify_deadline_reached')::boolean is true then 'accepted_unverified'
  when (p->>'accepted')::boolean is true then 'accepted_pending'
  when (p->>'definitive_rejection')::boolean is true and (p->>'prior_unknown')::boolean is not true then 'rejected'
  when (p->>'attempted')::boolean is true then 'send_unknown'
  else 'not_sent' end as result from q;
