-- SELECT only. Parameters come from one locked delivery and its validated evidence.
-- Worker send authorization and transport evidence are separate decisions.
with guard as (select * from jsonb_to_record($1::jsonb) as x(
  current_generation bigint, worker_generation bigint, lease_live boolean,
  route_active boolean, purpose_ok boolean, destination_ok boolean, digest_ok boolean,
  approved_revision_ok boolean, actor_ok boolean, identity_ok boolean,
  already_accepted boolean, already_verified boolean, conflict boolean))
select case
  when current_generation is null or current_generation is distinct from worker_generation
       or lease_live is not true then 'lost_lease'
  when already_accepted is true or already_verified is true then 'no_post'
  when conflict is not false or route_active is not true or purpose_ok is not true
    or destination_ok is not true or digest_ok is not true or approved_revision_ok is not true
    or actor_ok is not true or identity_ok is not true
    or already_accepted is null or already_verified is null then 'blocked'
  else 'start_attempt' end as result from guard;

-- Recovery of already observed evidence never grants a lease or clears a stop.
with obs as (select * from jsonb_to_record($1::jsonb) as x(
  same_attempt boolean, same_destination boolean, matching_digest boolean,
  kind text, status integer, complete boolean, matching_ids integer,
  conflicting boolean, identity_and_fields_match boolean, remote_id text))
select case
  when same_attempt is not true or same_destination is not true or matching_digest is not true then 'reject_evidence'
  when kind='send' and status=202 then 'record_acceptance'
  when kind='verify' and status=200 and conflicting is true then 'review_conflict'
  when kind='verify' and status=200 and complete is true and matching_ids=1 and conflicting is false
    and identity_and_fields_match is true and nullif(btrim(remote_id),'') is not null then 'record_verification'
  else 'keep_observation' end as result from obs;
