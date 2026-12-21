with wanted(name) as (values ('hommio_subject'),('hommio_subject_link'),('hommio_subject_purpose'),('hommio_external_identity'),('hommio_event'),('hommio_profile_evidence'),('hommio_profile_current'),('hommio_feature_snapshot'),('hommio_dimension_def'),('hommio_dimension_value'),('hommio_sn_dimension'),('hommio_segment_membership'),('hommio_klaviyo_member_cache'),('hommio_saved_audience')),
objs as (select n.nspname as ns,c.relname as n,c.relkind as k,c.relrowsecurity as r, 
(select string_agg(a.attname||':'||format_type(a.atttypid,a.atttypmod),',' order by a.attnum) from pg_attribute a where a.attrelid=c.oid and a.attnum>0 and not a.attisdropped) as cols
from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname in ('public','hi') and c.relkind in ('r','v','m','p','f'))
select now() as observed_at,to_regnamespace('hi') is not null as hi_present,
(select jsonb_object_agg(name,to_regclass('public.'||name) is not null) from wanted) as names,
(select jsonb_agg(n order by n) from objs where ns='public' and n ~ '(profile|feature|consent|permission|metric|audience|visitor|member|identity|subject|predict|segment|subscriber|klaviyo|event|dimension|session|shopper|customer|^hommio_)') as inventory,
(select jsonb_object_agg(n,jsonb_build_object('k',k,'rls',r,'fields',cols)) from objs where n in (select name from wanted) or n in ('hommio_device_session','klaviyo_profile','klaviyo_profile_segment','klaviyo_profile_predictive','klaviyo_event','hommio_klaviyo_card_binding','hommio_card','hommio_list_item','hommio_survey_response')) as specs,
(select count(*) from public.hommio_dimension_def) as dimensions,
(select count(*) from public.hommio_sn_dimension) as sn,
(select jsonb_object_agg(dimension_key,num) from (select dimension_key,count(*) num from public.hommio_dimension_value group by dimension_key) d) as values_by_dimension,
(select count(*) from public.hommio_klaviyo_directory_snapshot) as directories,
(select count(*) from public.hommio_klaviyo_member_cache) as member_cache,
(select max(version) from supabase_migrations.schema_migrations) as migration_tip;
