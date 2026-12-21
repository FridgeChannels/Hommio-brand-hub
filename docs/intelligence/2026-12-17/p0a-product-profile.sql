begin;
create or replace function public.hommio_product_profile(p_customer bigint,p_shop text,p_product uuid)
returns jsonb language sql stable security definer set search_path='' as $$
 with objects as materialized (
 select a.*,s.scope_kind,s.market from hi.active_catalog_object a join hi.scope s using(customer_id,channel,scope_id)
 join hi.scope store on (store.customer_id,store.channel,store.scope_id)=(a.customer_id,a.channel,a.product_store_id)
 where (a.customer_id,a.channel,a.product_id,store.provider,store.store_ref)=(p_customer,'dtc',p_product,'shopify',p_shop)
 ), root as (select * from objects where scope_kind='store' and kind='product'),
 offers as (
 select o.id,o.market,f.amount,f.currency,f.availability,f.source_ref,f.observed_at,f.expires_at from objects o
 cross join lateral (select f.* from hi.offer f where (f.customer_id,f.channel,f.scope_id,f.object_id)=(o.customer_id,o.channel,o.scope_id,o.id)
 and f.observed_at<=statement_timestamp() order by f.revision desc limit 1) f
 where o.scope_kind='market_catalog' and f.object_revision=o.revision and f.expires_at>statement_timestamp()
 )
 select jsonb_build_object('catalogRevision',r.revision,'variants',coalesce((select jsonb_agg(jsonb_build_object('sku',v.sku,'reference',v.variant_ref,
 'revision',o.revision,'options',v.options_map,'observedAt',v.changed_at) order by v.variant_ref)
 from objects o join hi.variant v on (v.customer_id,v.channel,v.scope_id,v.object_id)=(o.customer_id,o.channel,o.scope_id,o.id)
 where o.parent_id=r.id and o.scope_id=r.scope_id),'[]'),'offers',coalesce((select jsonb_agg(to_jsonb(offers) order by market,id) from offers),'[]'),
 'availability',case when exists(select from offers) then 'by_market' else 'unknown' end,
 'attributes',coalesce((select jsonb_agg(jsonb_build_object('key',d.code,'value',coalesce(to_jsonb(a.value_text),to_jsonb(a.value_num),to_jsonb(a.value_bool),
 to_jsonb(a.value_at),to_jsonb(a.value_codes)),'unit',a.unit,'source',a.source_kind,'verifiedAt',a.verified_at) order by d.code)
 from hi.attribute a join hi.definition d on (d.customer_id,d.channel,d.scope_id,d.id)=(a.customer_id,a.channel,a.scope_id,a.definition_id)
 where (a.customer_id,a.channel,a.scope_id,a.object_id,a.object_revision,a.review_state)=(p_customer,'dtc',r.scope_id,r.id,r.revision,'approved')
 and d.domain='attribute' and d.namespace<>'shopping.match' and d.valid_from<=statement_timestamp() and (d.retired_at is null or d.retired_at>statement_timestamp())
 and a.available_at<=statement_timestamp() and (a.expires_at is null or a.expires_at>statement_timestamp())),'[]')) from root r;
$$;
revoke all on function public.hommio_product_profile(bigint,text,uuid) from public,anon,authenticated;
grant execute on function public.hommio_product_profile(bigint,text,uuid) to service_role;
notify pgrst,'reload schema';
commit;
