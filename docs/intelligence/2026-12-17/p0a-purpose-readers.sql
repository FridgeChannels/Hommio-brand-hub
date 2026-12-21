begin read only;
with functions as (
 select n.nspname||'.'||p.proname as name,p.prosrc as body
 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
 where n.nspname in ('public','hi') and p.prokind='f' and p.prosrc like '%local-%'
), observed as (
 select name,array_agg(distinct m[1] order by m[1]) as policy_literals,
 body like '%hi.commerce_permission_at(%' or body like '%hi.continuous_analysis_permission(%' as shared_guard,
 body like '%hi.permission %' or body like '%hi.permission;% ' as mentions_permission
 from functions cross join lateral regexp_matches(body,'''(local-[-a-z0-9]+-v[0-9]+)''','g') m
 group by name,body
)
select jsonb_pretty(jsonb_build_object('at',statement_timestamp(),'objects',coalesce(jsonb_agg(to_jsonb(observed) order by name),'[]'))) from observed;
rollback;
