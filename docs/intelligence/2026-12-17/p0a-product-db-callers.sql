begin read only;
select jsonb_pretty(jsonb_agg(jsonb_build_object('function',p.oid::regprocedure::text,
 'mentionsExternalId',p.prosrc ~* '\mexternal_id\M','mentionsScope',p.prosrc ~* '\msource_scope_id\M',
 'oldUpsert',p.prosrc ~* 'on conflict[[:space:]]*\([[:space:]]*customer_id[[:space:]]*,[[:space:]]*channel[[:space:]]*,[[:space:]]*external_id',
 'definitionFingerprint',md5(pg_get_functiondef(p.oid))) order by p.oid::regprocedure::text))
from pg_proc p join pg_namespace n on n.oid=p.pronamespace
where n.nspname='public' and p.prokind='f' and p.prosrc ~* '\mhommio_product\M';
rollback;
