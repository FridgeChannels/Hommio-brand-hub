-- 仅目录和汇总复核，各 SELECT 分开使用，无 DDL。执行前确认目标和函数仍为只读。
-- pre
-- HOMMIO Intelligence | read-only metadata preflight | 2026-12-16
-- One SELECT. No application rows, credentials, function bodies or connection strings.
-- Run in the intended database. Existence doesn't certify grants, data or a working app.
WITH rels(obj) AS (
  VALUES ('hommio_card'),('hommio_sn_registered'),('hommio_device_session'),
         ('hommio_product'),('hommio_product_list_item'),('hommio_event'),
         ('hommio_list_item'),('hommio_list_operation'),('hommio_survey'),
         ('hommio_survey_question'),('hommio_survey_response'),('hommio_dimension_def'),
         ('hommio_sn_dimension'),('hommio_dimension_value'),('hommio_campaign'),
         ('hommio_saved_audience'),('hommio_klaviyo_member_cache')
), funcs(obj) AS (
  VALUES ('hommio_banner_saved_audiences(bigint,text)'),
         ('hommio_banner_save_audience(bigint,text,jsonb)'),
         ('hommio_audience_templates(bigint,text)'),
         ('hommio_card_shopping_list(text)'),
         ('hommio_shopping_recommendations(text)')
), named_funcs(obj) AS (
  VALUES ('hommio_edit_list'), ('hommio_edit_kitchen_batch'), ('hommio_household_facts'),
         ('hommio_bulk_audience_cards'), ('hommio_klaviyo_audience_catalog'),
         ('hommio_sn_facts'), ('hommio_sn_group_match')
), checks(kind,obj,observed) AS (
  SELECT 'version','PostgreSQL',current_setting('server_version')
  UNION ALL SELECT 'version','pgvector',coalesce((SELECT extversion FROM pg_extension WHERE extname='vector'),'missing')
  UNION ALL SELECT 'relation',r.obj,CASE WHEN c.oid IS NULL THEN 'missing'
    WHEN c.relkind IN ('v','m') THEN 'view'
    ELSE 'present / RLS='||c.relrowsecurity::text END
    FROM rels r LEFT JOIN pg_class c ON c.oid=to_regclass('public.'||r.obj)
  UNION ALL SELECT 'function_signature',obj,
      CASE WHEN to_regprocedure('public.'||obj) IS NULL THEN 'missing' ELSE 'present' END FROM funcs
  UNION ALL SELECT 'function_by_name',f.obj,coalesce(
     (SELECT string_agg(p.oid::regprocedure::text, ' / ' ORDER BY p.oid::regprocedure::text)
      FROM pg_proc p WHERE p.pronamespace='public'::regnamespace AND p.proname=f.obj),'missing')
      FROM named_funcs f
  UNION ALL SELECT 'constraint', c.relname||'.'||k.conname,
     pg_get_constraintdef(k.oid)||CASE WHEN k.convalidated THEN '' ELSE ' [check historical rows]' END
     FROM pg_constraint k JOIN pg_class c ON c.oid=k.conrelid
     WHERE c.relnamespace='public'::regnamespace AND c.relname IN
     ('hommio_event','hommio_product','hommio_list_item','hommio_list_operation','hommio_survey_response')
     AND k.contype IN ('p','u','f')
  UNION ALL SELECT 'review_rls_off',c.relname,
     'anon SELECT='||coalesce(has_table_privilege(to_regrole('anon'),c.oid,'SELECT')::text,'unknown')||
     ' / authenticated SELECT='||coalesce(has_table_privilege(to_regrole('authenticated'),c.oid,'SELECT')::text,'unknown')
     FROM pg_class c WHERE c.relnamespace='public'::regnamespace
        AND c.relkind IN ('r','p') AND left(c.relname,7)='hommio_' AND NOT c.relrowsecurity
  UNION ALL SELECT 'vector_fields','public.hommio_*',count(*)::text
    FROM pg_attribute a JOIN pg_class c ON c.oid=a.attrelid JOIN pg_type t ON t.oid=a.atttypid
    WHERE c.relnamespace='public'::regnamespace AND left(c.relname,7)='hommio_'
      AND a.attnum>0 AND NOT a.attisdropped AND t.typname IN ('vector','halfvec','sparsevec')
)
SELECT kind,obj,observed FROM checks ORDER BY kind,obj;

-- cnt
select count(*) n,(select extnamespace::regnamespace::text from pg_extension where extname='vector') vs,now() t from pg_class c where c.relnamespace='public'::regnamespace and c.relkind in('v','m','p','r');

-- access
select current_setting('pgrst.db_schemas',true) api_setting,has_schema_privilege('anon','public','USAGE') anon_usage,has_schema_privilege('authenticated','public','USAGE') auth_usage, (select count(*) from public.hommio_card) cards,(select count(*) from public.hommio_sn_registered) registered, (select count(*) from pg_roles where rolname in ('anon','authenticated') and rolbypassrls) bypass;

-- orphan
select (select count(*) from hommio_list_item) items, (select count(*) from hommio_list_item l left join hommio_card c using(customer_id,sn) where c.sn is null) list_orphans,(select count(*) from hommio_event e left join hommio_sn_registered c using(customer_id,channel,sn) where c.sn is null) event_unmapped,(select count(*) from hommio_survey_response r left join hommio_survey_question q on q.id=r.question_id and q.survey_id=r.survey_id where q.id is null) wrong_question,(select count(*) from hommio_klaviyo_member_cache where fetched_at>now()-interval '5 minutes') fresh_members, (select count(*) from hommio_demo_banner_card_tag) demo_tags;

-- matrix
select current_timestamp at time zone 'UTC' as measured_utc, (select count(*) from hommio_klaviyo_audience_catalog(826)) selectable, (select count(*) from hommio_klaviyo_member_cache) caches,(select count(*) from hommio_klaviyo_card_binding) bindings,(select count(*) from hommio_toki_activity_event) activities,(select count(*) from hommio_purchase_intent) intents,(select count(*) from hommio_list_operation) ops,(select count(*) from hommio_sn_dimension) dims,(select count(*) from hommio_device_session where expires_at>now()) sessions,(select count(*) from hommio_product) products;

-- cardCount
select customer_id,channel,count(*) n from hommio_sn_registered group by 1,2 order by 1,2;

-- prod
select channel,count(*) n,count(*) filter(where external_id like 'gid://shopify/Product/%') gid,count(*) filter(where quikr_source is null) no_source,count(*) filter(where amazon_marketplace_id is not null) market,count(*) filter(where shopify_sku is not null) sku,count(*) filter(where price is not null) price from hommio_product group by 1;

-- productStatus
select p.customer_id,coalesce(p.status,'NULL') status,count(*) n,count(*) filter(where starts_with(p.quikr_source,'https://'||lower(s.shop_domain)||'/')) matched from hommio_product p join customer_shopify_config s using(customer_id) where channel='dtc' group by 1,2 order by 1,2;

-- sources
select e.channel,count(*) n,count(*) filter(where properties->>'sample'='true') sample,count(*) filter(where properties->>'demo'='true') demo,count(*) filter(where coalesce(properties->>'sample','false')<>'true' and sn not like 'sample-%' and properties->>'demo'='true') dashboard_demo_risk,count(*) filter(where properties->>'preview'='true') preview from hommio_event e group by 1;

-- events
with e as (select e.*,c.sn is not null and e.occurred_at between c.created_at and now() and coalesce(properties->>'demo','false')='false' and coalesce(properties->>'sample','false')='false' as base from public.hommio_event e left join public.hommio_sn_registered c using(customer_id,channel,sn)) select channel,name,count(*) total,count(*) filter(where base) base,count(*) filter(where base and properties ? 'search_id') linked,count(*) filter(where base and properties ? 'impression_id') shown,count(*) filter(where base and properties->>'source'='registered_card') marked from e group by 1,2 order by 1,2;

-- active
with b as materialized (select customer_id,channel, f.* from (select distinct customer_id,channel from public.hommio_sn_registered) s cross join lateral public.hommio_bulk_audience_cards(customer_id,channel,true) f), a as materialized(select b.*,public.hommio_sn_facts(customer_id,channel,sn)->'active_time' one from b where tags ? 'active_time') select channel,count(*) bulk,count(one) comparable,count(*) filter(where one is distinct from tags->'active_time') different from a group by channel;

-- coverage
with b as materialized (select customer_id,channel, f.* from (select distinct customer_id,channel from public.hommio_sn_registered) s cross join lateral public.hommio_bulk_audience_cards(customer_id,channel,true) f) select channel,k,count(*) cards from b left join lateral jsonb_object_keys(tags) k on true group by 1,2 order by 1,2;

-- sv
select q.audience_key,count(distinct q.id) questions,count(r.id) answers from hommio_survey_question q left join hommio_survey_response r on (r.question_id,r.survey_id)=(q.id,q.survey_id) group by 1;

-- shop
with brands as (select distinct customer_id from hommio_card union select customer_id from customer_shopify_config union select customer_id from customer_klaviyo_config union select customer_id from hommio_integration where provider='toki') select b.customer_id brand,exists(select from hommio_card c where c.customer_id=b.customer_id) has_card, s.status,s.auth_type,s.scopes,s.api_version,s.access_token_ref is not null token_set,s.shopify_shop_id is not null stable_shop,s.shopify_customer_account_client_id is not null customer_app, (select max(finished_at) from hommio_shopify_catalog_sync j where (j.customer_id,j.shop_domain)=(b.customer_id,s.shop_domain)) synced,(select count(*) from hommio_product p where p.customer_id=b.customer_id and p.channel='dtc' and p.quikr_source like 'https://'||lower(s.shop_domain)||'/%' and coalesce(p.status,'') not in ('draft','archived')) matched,(select count(*) from hommio_device_session d where (d.customer_id,d.shop_domain)=(b.customer_id,s.shop_domain) and expires_at>now()) sessions,(select count(*) from hommio_purchase_intent i where (i.customer_id,i.shop_domain)=(b.customer_id,s.shop_domain) and order_id is not null) with_order from brands b left join customer_shopify_config s using(customer_id) order by 1;

-- kl
select k.customer_id brand,exists(select from hommio_card c where c.customer_id=k.customer_id) has_card,k.api_revision,k.scopes,k.token_expires_at>now() access_current,k.oauth_refresh_ref is not null refresh_set,k.segment_account_id is not null account_set,k.segment_shop_domain=s.shop_domain same_shop,k.segment_sync_status,k.segment_count,k.segment_synced_at, (select count(*) from hommio_klaviyo_audience_catalog(k.customer_id)) selectable from customer_klaviyo_config k left join customer_shopify_config s using(customer_id) order by 1;

-- toki
select i.customer_id brand,i.status,i.checked_at,i.toki_reauthorization_required,i.toki_shop_domain=s.shop_domain same_shop,i.secret_ref is not null configured,i.toki_memberships_synced_at, (select count(*) from hommio_toki_membership m where (m.customer_id,m.shop_domain)=(i.customer_id,i.toki_shop_domain) and m.is_active) tiers,(select count(*) from hommio_toki_tier_observation m where (m.customer_id,m.shop_domain)=(i.customer_id,i.toki_shop_domain)) observations,(select max(m.synced_at) from hommio_toki_catalog m where (m.customer_id,m.shop_domain)=(i.customer_id,i.toki_shop_domain)) catalog from hommio_integration i left join customer_shopify_config s using(customer_id) where i.provider='toki' order by 1;

-- lookup
select name,version,md5(trim(array_to_string(statements,E'\n'))) trimmed,array_length(statements,1) n from supabase_migrations.schema_migrations where name in ('hommio_bulk_audience_evidence','hommio_demo_banner_personal_facts','hommio_toki_confirmed_reward_amount');

-- migcheck
select p.proname,md5(trim(p.prosrc)) body_digest,pg_get_function_arguments(p.oid) args,has_function_privilege('service_role',p.oid,'execute') service from pg_proc p where pronamespace='public'::regnamespace and proname in ('hommio_bulk_audience_cards','hommio_banner_personal_facts','hommio_sn_validate_groups','hommio_sn_validate_scope','hommio_sn_preview','hommio_banner_audience_estimate');

-- funcs
select p.proname n, pg_get_function_arguments(p.oid) args,pg_get_function_result(p.oid) result,array(select left(trim(l),230) from regexp_split_to_table(prosrc,E'\n') l where l ~* '(zone|source|active_time|quikr|grant|registered|segment|authorization|expires|interval|demo|order by|token_ref|\mnow\()') lines from pg_proc p where pronamespace='public'::regnamespace and proname in('hommio_household_facts','hommio_sn_facts','hommio_bulk_audience_cards','hommio_klaviyo_audience_catalog','hommio_banner_personal_facts','hommio_klaviyo_card_identity','hommio_sn_registered');

-- details
select proname,array(select left(trim(l),200) from regexp_split_to_table(prosrc,E'\n') l where l ~* '(on conflict|external_id|archived|source|sample|demo|test|preview|registered_card|survey_id|status|order_id)') lines from pg_proc where pronamespace='public'::regnamespace and proname in ('hommio_apply_shopify_catalog_sync','hommio_apply_amazon_catalog_sync','hommio_sn_facts','hommio_household_facts','hommio_bulk_audience_cards','hommio_record_card_open');

-- rows
select proname,array(select left(trim(l),200) from regexp_split_to_table(prosrc,E'\n') l where l ~* '(on conflict|external_id|archived|source|marketplace|seller|sample|demo|preview|status|order_id)') lines from pg_proc where pronamespace='public'::regnamespace and proname in ('hommio_apply_shopify_catalog_rows','hommio_save_amazon_catalog','hommio_sn_facts');

-- views
select viewname,regexp_replace(definition,'\s+',' ','g') definition from pg_views where schemaname='public' and viewname='hommio_sn_registered';

-- migs
select version,name,md5(array_to_string(statements, E'\n')) digest from supabase_migrations.schema_migrations order by version;

-- meta
select c.relname n, c.relkind k, c.relrowsecurity r, c.relforcerowsecurity force_rls, c.reltuples::bigint est,pg_total_relation_size(c.oid) bytes, c.reloptions opts,
array(select role||':'||string_agg(priv,',' order by priv) from unnest(array['anon','authenticated','service_role']) role cross join unnest(array['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER']) priv where has_table_privilege(role,c.oid,priv) group by role order by role) grants,
array(select polname||':'||polcmd::text from pg_policy where polrelid=c.oid) policies,
array(select tgname||'→'||tgfoid::regprocedure::text from pg_trigger where tgrelid=c.oid and not tgisinternal) triggers,
array(select conname||' '||pg_get_constraintdef(oid) from pg_constraint where conrelid=c.oid order by conname) constraints,
array(select indexdef from pg_indexes where schemaname='public' and tablename=c.relname) indexes,
array(select attname||' '||format_type(atttypid,atttypmod)||case when attnotnull then ' NOT NULL' else '' end||case when attidentity<>'' then ' IDENTITY '||attidentity::text when adbin is not null then ' DEFAULT '||left(pg_get_expr(adbin,adrelid),150) else '' end from pg_attribute a left join pg_attrdef d on d.adrelid=c.oid and d.adnum=a.attnum where attrelid=c.oid and attnum>0 and not attisdropped order by attnum) cols
from pg_class c where c.relnamespace='public'::regnamespace and c.relkind in('v','m','p','r') order by 1;

-- rpc
with funcs as (select p.oid::regprocedure::text sig,proname n,prosecdef definer,provolatile vol,has_function_privilege('anon',p.oid,'EXECUTE') anon_exec,has_function_privilege('authenticated',p.oid,'EXECUTE') auth_exec, md5(prosrc) hash,prosrc from pg_proc p where p.pronamespace='public'::regnamespace and p.prokind='f' and not exists(select 1 from pg_depend where objid=p.oid and deptype='e' and classid='pg_proc'::regclass)) select sig,n,definer,vol,anon_exec,auth_exec,hash,array(select distinct m[1] from regexp_matches(lower(prosrc),'\m([a-z_][a-z0-9_]*)\M','g') m where m[1] in (select relname from pg_class where relnamespace='public'::regnamespace and relkind in('r','p','v','m') union select n from funcs) order by 1) refs from funcs order by sig;
-- vdeps
select v.relname view_name, array_agg(distinct c.relname) dependencies, md5(pg_get_viewdef(v.oid)) hash from pg_class v join pg_rewrite r on r.ev_class=v.oid join pg_depend d on d.objid=r.oid and d.classid='pg_rewrite'::regclass and d.refclassid='pg_class'::regclass join pg_class c on c.oid=d.refobjid and c.oid<>v.oid where v.relnamespace='public'::regnamespace and v.relkind='v' and left(v.relname,7)='hommio_' group by v.relname,v.oid;

-- demo
select name,count(*) n from hommio_event where properties->>'demo'='true' group by name order by name;

-- privcheck
select p.proname, pg_get_function_result(p.oid) result, has_function_privilege('service_role',p.oid,'EXECUTE') service from pg_proc p where pronamespace='public'::regnamespace and (proname like 'hommio_audience%' or proname like 'hommio_worker_%' or proname like 'hommio_banner_%') order by 1;

-- track
select channel, count(*) filter(where name='quikr_search' and jsonb_typeof(properties->'result_ids')='array') trackable, count(*) filter(where name='quikr_search' and properties->>'outcome'='hit') hit,count(*) filter(where name='outbound_jump' and properties?'coupon_id') coupon_jump from hommio_event e join hommio_sn_registered c using(customer_id,channel,sn) where e.occurred_at between c.created_at and now() and coalesce(properties->>'demo','false')='false' and coalesce(properties->>'sample','false')='false' group by 1;
-- batch
select proname, array(select left(trim(l),200) from regexp_split_to_table(prosrc,E'\n') l where l ~* '(item_operation|operation_id|hommio_list_operation|edit_list|kitchen|p_operation|reward|claim|member)') lines from pg_proc where pronamespace='public'::regnamespace and proname in ('hommio_edit_list','hommio_edit_kitchen_batch','hommio_toki_native_card_action','hommio_toki_card_action') order by proname;
