-- 两个只读查询内核。在受控事务提供的输入关系上求值，输入字段和权限检查见 profile-membership.md。
-- profile_current
with eligible as (
  select q.* from request_scope q where q.actor_ok and q.access_ok
), ranked as (
  select p.*, row_number() over (order by p.effective_at desc, p.revision desc) as pos
  from eligible q join property_rows p
    on (p.customer_id,p.channel,p.scope_id,p.subject_id,p.purpose,p.definition_id)
     = (q.customer_id,q.channel,q.scope_id,q.subject_id,q.purpose,q.definition_id)
  where p.effective_at<=q.as_of and p.available_at<=q.known_at
), chosen as (
  select q.subject_id,p.value_ref,
    case when p.pos is null then 'unknown'
         when p.source_ok is not true then 'unavailable'
         when p.state<>'selected' then p.state
         when p.valid_until is not null and p.valid_until<=q.as_of then 'expired'
         else 'selected' end as state
  from eligible q left join ranked p on p.pos=1
)
select subject_id,state,case when state='selected' then value_ref end as value_ref
from chosen;

-- member_current
with eligible as (
  select q.* from request_scope q where q.actor_ok and q.access_ok
), observations as (
  select m.*
  from eligible q join member_rows m
    on (m.customer_id,m.channel,m.scope_id,m.subject_id,m.purpose,m.group_id)
     = (q.customer_id,q.channel,q.scope_id,q.subject_id,q.purpose,q.group_id)
  where m.effective_at<=q.as_of and m.available_at<=q.known_at
), ordered as (
  select m.*, case when count(source_order) over at_time=count(*) over at_time then source_order end as proven_order
  from observations m window at_time as (partition by effective_at,available_at)
), distinct_observations as (
  select distinct effective_at,available_at,proven_order,result,source_ok,history_ok,observed_at,expires_at
  from ordered
), positions as (
  select effective_at,available_at,proven_order,count(*) as variants,
    case when count(*)=1 then min(result) else 'unknown' end as result,
    min(case when source_ok is true then 1 else 0 end) as readable,
    max(case when history_ok is true then 1 else 0 end) as history_readable,
    min(expires_at) as expires_at,min(observed_at) as observed_at
  from distinct_observations group by effective_at,available_at,proven_order
), ranked as (
  select m.*, row_number() over (order by effective_at desc,available_at desc,proven_order desc) as pos
  from positions m
), confirmed as (
  select m.*, row_number() over (order by effective_at desc,available_at desc,proven_order desc) as pos
  from positions m where history_readable=1 and (variants>1 or result in ('yes','no'))
)
select q.subject_id,
  case when m.pos is null or m.variants<>1 or m.readable<>1 or m.expires_at is null or m.expires_at<=q.as_of then 'unknown'
       else m.result end as current_result,
  case when h.variants=1 then h.result end as last_confirmed_result,
  case when h.variants=1 then h.observed_at end as last_confirmed_at
from eligible q left join ranked m on m.pos=1
left join confirmed h on h.pos=1;
