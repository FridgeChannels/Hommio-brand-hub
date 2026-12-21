-- Optional extract from a trusted source snapshot. Only PostgreSQL catalogs are read.
-- One JSON object per requested definition, including an explicit null when absent.
BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL search_path = pg_catalog;
WITH wanted_policy(tbl, obj) AS (VALUES
  ('legal_document','legal_document anon read'), ('magnet_brand_param','magnet_brand_param_select_public'),
  ('magnet_brand_param','magnet_brand_param_update_public'), ('magnet_pricing_plan','magnet_pricing_plan_read'),
  ('shopify_products','products_insert_public'), ('shopify_products','products_select_public')
), wanted_trigger(tbl, obj) AS (VALUES
  ('fc_order_shipment','set_fc_order_shipment_updated_at'),
  ('shipping_address','trigger_ensure_single_default_address'),
  ('shipping_address','trigger_update_shipping_address_updated_at'), ('shopify_products','products_set_updated_at')
), parents(tbl) AS (VALUES ('campaign'),('shop_order'),('user')),
wanted_fk(tbl,obj) AS (VALUES
  ('event_log','event_log_campaign_id_fkey'),('payment','payment_shop_order_id_fkey'),
  ('user_action_log','fk_user_action_log_user'),('user_chat_log','user_chat_log_user_id_fkey')
), evidence(kind, tbl, obj, definition) AS (
  SELECT 'policy', w.tbl, w.obj, (SELECT to_jsonb(p) - 'schemaname' FROM pg_policies p
    WHERE p.schemaname='public' AND p.tablename=w.tbl AND p.policyname=w.obj)
  FROM wanted_policy w
  UNION ALL
  SELECT 'trigger', w.tbl, w.obj, (SELECT jsonb_build_object('ddl',pg_get_triggerdef(t.oid),
    'enabled',t.tgenabled,'function',pg_get_functiondef(t.tgfoid),
    'function_owner',pg_get_userbyid(p.proowner),'function_acl',p.proacl)
    FROM pg_trigger t JOIN pg_proc p ON p.oid=t.tgfoid
    WHERE t.tgrelid=to_regclass(format('public.%I',w.tbl)) AND NOT t.tgisinternal AND t.tgname=w.obj)
  FROM wanted_trigger w
  UNION ALL
  SELECT 'foreign_key', w.tbl, w.obj, (SELECT to_jsonb(pg_get_constraintdef(c.oid))
    FROM pg_constraint c WHERE c.contype='f' AND c.conrelid=to_regclass(format('public.%I',w.tbl))
    AND c.conname=w.obj)
  FROM wanted_fk w
  UNION ALL
  SELECT 'parent', w.tbl, w.tbl, (SELECT jsonb_build_object('kind',c.relkind,'owner',pg_get_userbyid(c.relowner),
    'rls',c.relrowsecurity,'force_rls',c.relforcerowsecurity,'acl',c.relacl,
    'columns',(SELECT jsonb_agg(jsonb_build_object('name',a.attname,'type',format_type(a.atttypid,a.atttypmod),
      'not_null',a.attnotnull,'default',pg_get_expr(d.adbin,d.adrelid),'identity',a.attidentity,
      'generated',a.attgenerated) ORDER BY a.attnum) FROM pg_attribute a
      LEFT JOIN pg_attrdef d ON d.adrelid=a.attrelid AND d.adnum=a.attnum
      WHERE a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped),
    'constraints',(SELECT jsonb_object_agg(k.conname,pg_get_constraintdef(k.oid)) FROM pg_constraint k
      WHERE k.conrelid=c.oid),
    'indexes',(SELECT jsonb_agg(pg_get_indexdef(i.indexrelid) ORDER BY i.indexrelid::regclass::text)
      FROM pg_index i WHERE i.indrelid=c.oid),
    'policies',(SELECT jsonb_agg(to_jsonb(p) ORDER BY p.policyname) FROM pg_policies p
      WHERE p.schemaname='public' AND p.tablename=w.tbl),
    'triggers',(SELECT jsonb_agg(pg_get_triggerdef(t.oid) ORDER BY t.tgname) FROM pg_trigger t
      WHERE t.tgrelid=c.oid AND NOT t.tgisinternal))
    FROM pg_class c WHERE c.oid=to_regclass(format('public.%I',w.tbl)))
  FROM parents w
)
SELECT jsonb_build_object('kind',kind,'table',tbl,'object',obj,'definition',definition,
  'table_rls',(SELECT c.relrowsecurity FROM pg_class c WHERE c.oid=to_regclass(format('public.%I',tbl))))
FROM evidence ORDER BY kind,tbl,obj;
ROLLBACK;
