with p as (select oid::regprocedure::text sig,md5(prosrc) digest,prosrc from pg_proc where pronamespace='public'::regnamespace and prokind='f' and not exists(select 1 from pg_depend where objid=pg_proc.oid and deptype='e' and classid='pg_proc'::regclass)), hits as (
select sig, digest, array(select distinct lower(regexp_replace(m[1],'\s+',' ','g')) from regexp_matches(prosrc,'\m((?:insert\s+into|update|delete\s+from|from|join)\s+(?:public\.)?(?:hommio|fc|klaviyo|shop|magnet|channel)_[a-z0-9_]+)\M','gi') m order by 1) as refs from p)
select now() observed_at, (select jsonb_object_agg(sig,digest) from hits) hashes,
(select jsonb_object_agg(sig,refs) from hits where cardinality(refs)>0) refs,
(select jsonb_agg(key order by key) from public.hommio_metric_def) boards,
(select jsonb_agg(jsonb_build_array(d.key,d.grain,d.value_type,d.filterable,s.position,s.source) order by d.key) from public.hommio_dimension_def d left join public.hommio_sn_dimension s using(key)) dims;
