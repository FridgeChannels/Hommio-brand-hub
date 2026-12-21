-- H01/H02. Read-only aggregate and object names only. No RPC invocation.
with wanted(signature) as (values
 ('hommio_banner_saved_audiences(bigint,text)'),('hommio_banner_save_audience(bigint,text,jsonb)'),
 ('hommio_audience_templates(bigint,text)'),('hommio_sn_validate_groups(jsonb)'),
 ('hommio_sn_validate_scope(bigint,text,jsonb,boolean)'),
 ('hommio_edit_list(bigint,text,uuid,uuid,text,text,boolean,integer)'),
 ('hommio_edit_kitchen_batch(bigint,text,uuid,jsonb,jsonb,boolean,text,text,text)')),
 f as (select w.signature,p.oid,pg_get_function_result(p.oid) result,
 (select count(*) from pg_proc z where z.pronamespace='public'::regnamespace and z.proname=split_part(signature,'(',1)) variants,
 md5(btrim(replace(p.prosrc,chr(13),''),E' \t\n')) body_hash,p.prosecdef as definer,
 has_function_privilege('anon',p.oid,'EXECUTE') anon, has_function_privilege('authenticated',p.oid,'EXECUTE') auth,
 has_function_privilege('service_role',p.oid,'EXECUTE') svc
 from wanted w left join pg_proc p on p.oid=to_regprocedure('public.'||w.signature)),
 op as (select case when jsonb_typeof(request)='array' then
 case when request->>1 in ('add','delete','edit','toggle','remove','clear','purchase','check') then request->>1 else 'other-array' end
 when jsonb_typeof(request->'changes')='array' then 'batch' else 'other' end kind,
 count(*) as n, sum(case when jsonb_typeof(request->'changes')='array' then jsonb_array_length(request->'changes') end) children from public.hommio_list_operation group by 1),
 card_open as (select i.customer_id,i.sn,lower(btrim(i.label)),count(*) n from public.hommio_list_item i
 where not i.purchased and exists(select 1 from public.hommio_sn_registered v where v.customer_id=i.customer_id and v.sn=i.sn) group by 1,2,3),
 mig as (select version, name, cardinality(statements) n,
 md5(btrim(replace(array_to_string(statements,E'\n'),chr(13),''), E' \t\n')) body_md5
 from supabase_migrations.schema_migrations where name like 'hommio%')
select now() as observed_at,current_setting('server_version') as db_version,
 to_regclass('public.hommio_saved_audience') is not null as saved_exists,
 to_regnamespace('hi') is not null as hi_exists,
 (select array_agg(rolname order by rolname) from pg_roles where rolname in ('hi_admin','hi_identity','hi_ingest','hi_queue','hi_catalog','hi_publish','hi_audit','hi_reader')) as existing_roles,
 (select jsonb_agg(to_jsonb(f)-'oid' order by signature) from f) as rpc,
 (select jsonb_object_agg(attname,format_type(atttypid,atttypmod)) from pg_attribute where attrelid='public.hommio_campaign'::regclass and attname in ('id','customer_id','channel','name','sn_groups','draft_payload','updated_at') and not attisdropped) as campaign,
 has_table_privilege('service_role','public.hommio_campaign','select') campaign_read,
 (select count(*) from public.hommio_card) cards,
 (select count(*) from public.hommio_sn_registered) registered,
 (select count(*) from public.hommio_list_item) items,
 (select count(*) from public.hommio_list_item i where not exists(select 1 from public.hommio_card c where (c.customer_id,c.sn)=(i.customer_id,i.sn))) orphan,
 (select count(*) from public.hommio_list_item i where not exists(select 1 from public.hommio_sn_registered c where (c.customer_id,c.sn)=(i.customer_id,i.sn))) outside_registered,
 (select count(*) from card_open where n>1) duplicate_groups,
 (select sum(n) from card_open) registered_open,
 (select convalidated from pg_constraint where conrelid='public.hommio_list_item'::regclass and conname='hommio_list_item_card_fk') validated,
 (select jsonb_agg(to_jsonb(op) order by kind) from op) op_counts,
 (select count(*) from pg_class where relnamespace='public'::regnamespace and left(relname,7)='hommio_' and relkind in ('r','p') and not relrowsecurity and has_table_privilege('anon',oid,'SELECT') and has_table_privilege('authenticated',oid,'SELECT')) rls_off_read_both,
 (select jsonb_agg(to_jsonb(mig) order by version) from mig) as migration_history;
