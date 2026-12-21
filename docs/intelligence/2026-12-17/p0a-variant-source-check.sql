begin;
do $$
declare sc uuid; pid uuid:='90170000-0000-4000-8000-000000000001'; gid text:='gid://shopify/ProductVariant/999000007219';
 r jsonb; first_id uuid; options jsonb:='{"Flavor":"Vanilla"}'; ts timestamptz:=statement_timestamp();
begin
 select scope_id into strict sc from hi.scope where customer_id=9017 and store_ref='hommio-p0a-demo.myshopify.com' and channel='dtc' and scope_kind='store';
 r:=hi.observe_catalog_variant(9017,sc,pid,gid,7,ts,'00127',options,'active');
 if r->>'state' is distinct from 'observed' then raise exception 'observation missing'; end if;
 first_id:=(r->>'object')::uuid;
 if not exists(select from hi.variant where object_id=first_id and sku='00127' and options_map=options and revision=7) then raise exception 'lost source shape'; end if;
 if hi.observe_catalog_variant(9017,sc,pid,gid,7,ts,'00127',options,'active') is distinct from r
 or hi.observe_catalog_variant(9017,sc,pid,gid,6,ts,'888',options,'active')->>'state' is distinct from 'stale'
 or hi.observe_catalog_variant(9017,sc,pid,gid,7,ts,'888',options,'active')->>'state' is distinct from 'revision_conflict' then raise exception 'bad source revision'; end if;
 if hi.observe_catalog_variant(9017,gen_random_uuid(),pid,gid,8,ts,'00127',options,'active')->>'state' is distinct from 'unavailable'
 or hi.observe_catalog_variant(9017,sc,'90170000-0000-4000-8000-000000000002',gid,8,ts,'00127',options,'active')->>'state' is distinct from 'identity_conflict' then raise exception 'bad parent'; end if;
 perform hi.observe_catalog_variant(9017,sc,pid,gid,9,ts,'00128',options,'archived');
 if exists(select from hi.active_catalog_object where id=first_id) or (select count(*) from hi.object_revision where object_id=first_id)<>2 then raise exception 'withdrawal missing'; end if;
 r:=hi.observe_catalog_variant(9017,sc,pid,gid,10,ts,'00128',options,'active');
 if (r->>'object')::uuid<>first_id or not exists(select from hi.active_catalog_object where id=first_id) then raise exception 'active version missing'; end if;
 raise notice 'PASS SKU, options, source replay, stale/conflict, wrong store/parent, archive/reactivation';
end $$;
rollback;
