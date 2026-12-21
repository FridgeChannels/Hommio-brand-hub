-- Candidate statements, not an installer or RPC. Bind the typed source key on the server.
-- Q1: Both writers lock the immutable first version, then run Q2 in a NEW READ COMMITTED statement.
select id from hi.external_campaign_version
where (customer_id,channel,scope_id,platform,account_ref,campaign_ref) =
      ($1::bigint,$2::text,$3::uuid,$4::text,$5::text,$6::text)
  and revision = 1
for update;

-- Q2: Archive-only gate. $7 is the preview/approved campaign version ID. $8 is publish or serve.
with source as not materialized (
  select id, revision, source_archived
  from hi.external_campaign_version
  where (customer_id,channel,scope_id,platform,account_ref,campaign_ref) =
        ($1::bigint,$2::text,$3::uuid,$4::text,$5::text,$6::text)
), head as (
  select * from source order by revision desc limit 1
), baseline as (
  select * from source where id=$7::uuid
)
select case
  when $8::text is null or $8::text not in ('publish','serve') then 'invalid_mode'
  when not exists (select from head) then 'source_missing'
  when (select source_archived from head) is true then 'source_archived'
  when (select source_archived from head) is null then 'archive_unknown'
  when (select source_archived from baseline) is distinct from false then 'baseline_invalid'
  when exists (select from source where source_archived is true
               and revision > (select revision from baseline)) then 'archived_since_approval'
  when $8::text='publish' and (select id from head)<>$7::uuid then 'preview_stale'
  else 'pass'
end as reason;
