-- $1 brand, $2 channel, $3 store scope, $4 subject, $5 purpose, $6 invalidated evidence.
-- Internal observer/worker projection. Take keys from the authorized evidence record.
with root as (
  select cast($1 as bigint) as customer_id,cast($2 as text) as channel,cast($3 as uuid) as scope_id,
    cast($4 as uuid) as subject_id,cast($5 as text) as purpose,cast($6 as uuid) as evidence_id
), features as (
  select distinct l.feature_id from hi.lineage l join root r
  using(customer_id,channel,scope_id,subject_id,purpose,evidence_id)
), impacted as (
  select 'feature' as kind,feature_id as id from features
  union
  select 'selection',s.id from hi.profile_selection s join root r
    using(customer_id,channel,scope_id,subject_id,purpose) where s.evidence_id=r.evidence_id
  union
  select 'selection',s.id from hi.profile_selection s join root r
    using(customer_id,channel,scope_id,subject_id,purpose) join features f using(feature_id)
  union
  select 'selection',i.selection_id from hi.profile_selection_input i join root r
    using(customer_id,channel,scope_id,subject_id,purpose,evidence_id)
  union
  select 'selection',i.selection_id from hi.profile_selection_input i join root r
    using(customer_id,channel,scope_id,subject_id,purpose) join features f using(feature_id)
)
select kind,id from impacted order by kind,id;
