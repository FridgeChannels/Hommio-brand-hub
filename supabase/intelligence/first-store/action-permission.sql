create or replace function hi.commerce_permission_at(k bigint,sc uuid,sub uuid,use_name text,policy text,action_at timestamptz)
returns setof hi.permission language sql stable set search_path='' as $$
  with revisions as materialized (
    select p.* from hi.permission p where (p.customer_id,p.channel,p.scope_id,p.subject_id,p.purpose)=(k,'dtc',sc,sub,use_name)
      and greatest(p.available_at,p.effective_at)<=statement_timestamp()
  ), original as (
    select p.* from revisions p where greatest(p.available_at,p.effective_at)<=action_at order by p.revision desc limit 1
  )
  select p.* from original p where hi.policy_grants_source(p.policy_version,p.source_bases,policy) and p.state='allow'
    and action_at<=clock_timestamp() and p.expires_at>greatest(action_at,statement_timestamp())
    and (p.history_from is null or p.history_from<=action_at) and (p.history_until is null or action_at<p.history_until)
    and (p.revoked_at is null or p.revoked_at>statement_timestamp())
    and (p.revision=(select max(revision) from revisions) or exists(select from
      hi.continuous_source_permission(k,'dtc',sc,sub,use_name,p.id,action_at,policy)))
    and not exists(select from hi.tombstone t where (t.customer_id,t.channel,t.scope_id,t.purpose)=(k,'dtc',sc,use_name)
      and t.target_digest=extensions.digest(sub::text,'sha256') and t.cut_at<=statement_timestamp());
$$;
revoke all on function hi.commerce_permission_at(bigint,uuid,uuid,text,text,timestamptz) from public,anon,authenticated,service_role;
