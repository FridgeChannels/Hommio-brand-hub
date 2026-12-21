-- Read only. Scan public dependency names in prosrc; no procedure execution or business values.
with recursive functions as (
  select p.oid,p.proname,p.oid::regprocedure::text sig,p.prosrc from pg_proc p
  where p.pronamespace='public'::regnamespace and p.prokind='f' and left(p.proname,7)='hommio_'
), reach(oid) as (
 select oid from functions where proname in ('hommio_sn_validate_scope','hommio_sn_validate_groups','hommio_edit_list','hommio_edit_kitchen_batch')
 union
 select g.oid from reach r join functions f on f.oid=r.oid
 cross join lateral regexp_matches(f.prosrc,'public[.](hommio_[a-z0-9_]+)[[:space:]]*[(]','g') m
 join functions g on g.proname=m[1]
), info as (
 select f.sig, md5(btrim(replace(f.prosrc,chr(13),''), E' \t\n')) body_hash,
 has_function_privilege('anon',f.oid,'execute') as anon,
 has_function_privilege('authenticated',f.oid,'execute') as auth,
 has_function_privilege('service_role',f.oid,'execute') as svc,
 array(select distinct m[1] from regexp_matches(f.prosrc,'public[.](hommio_[a-z0-9_]+)','g') m order by 1) as refs
 from reach r join functions f using(oid))
select now() as observed_at,(select jsonb_agg(to_jsonb(i) order by sig) from info i) as deps,
 (select jsonb_agg(jsonb_build_object('version',version,'name',name,'n',cardinality(statements),
 'body_md5',md5(btrim(replace(array_to_string(statements,E'\n'),chr(13),''), E' \t\n'))) order by version)
 from supabase_migrations.schema_migrations where version in ('20261205071053','20261205072411','20261205072600')) as extra;
