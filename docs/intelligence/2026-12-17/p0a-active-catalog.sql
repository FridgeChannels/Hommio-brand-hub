-- Private read for product/variant analysis. Actual market offer, inventory and claim checks follow separately.
begin;
create or replace view hi.active_catalog_object with (security_invoker=true) as
select o.customer_id,o.channel,o.scope_id,o.id,o.kind,o.origin_ref,o.product_store_id,o.product_id,o.parent_id,o.revision
from hi.object o
join hi.scope location on (location.customer_id,location.channel,location.scope_id,location.state)=(o.customer_id,o.channel,o.scope_id,'active')
join hi.scope store on (store.customer_id,store.channel,store.scope_id,store.scope_kind,store.state)=(o.customer_id,o.channel,o.product_store_id,'store','active')
join public.hommio_product p on (p.id,p.customer_id,p.channel,p.source_scope_id)=(o.live_product_id,o.customer_id,o.channel,o.product_store_id)
join hi.object root on (root.customer_id,root.channel,root.scope_id,root.live_product_id,root.kind)=(o.customer_id,o.channel,o.product_store_id,o.live_product_id,'product')
join hi.object_revision r on (r.customer_id,r.channel,r.scope_id,r.object_id,r.revision)=(o.customer_id,o.channel,o.scope_id,o.id,o.revision)
where o.kind in ('product','variant') and o.withdrawn_at is null and lower(p.status)='active' and r.withdrawn_at is null
and (o.valid_until is null or o.valid_until>statement_timestamp()) and root.withdrawn_at is null
and (root.valid_until is null or root.valid_until>statement_timestamp())
and root.source_digest=extensions.digest(hi.catalog_product_fields(p)::text,'sha256')
and (o.kind<>'variant' or exists(select from hi.object parent where
 (parent.customer_id,parent.channel,parent.scope_id,parent.id,parent.kind,parent.live_product_id)=(o.customer_id,o.channel,o.scope_id,o.parent_id,'product',o.live_product_id)
 and parent.withdrawn_at is null and (parent.valid_until is null or parent.valid_until>statement_timestamp())))
and (o.scope_id=o.product_store_id or exists(select from hi.market_route rt where
 (rt.customer_id,rt.channel,rt.scope_id,rt.id,rt.market_scope_id)=(o.customer_id,o.channel,o.product_store_id,o.product_route_id,o.scope_id)
 and rt.valid_from<=statement_timestamp() and rt.available_at<=statement_timestamp() and (rt.valid_to is null or rt.valid_to>statement_timestamp())));
revoke all on hi.active_catalog_object from public,anon,authenticated,service_role;
commit;
