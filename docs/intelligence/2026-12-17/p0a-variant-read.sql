begin read only;
select jsonb_pretty(jsonb_agg(jsonb_build_object('scope',o.scope_id,'product',o.product_id,'object',o.id,'variantRef',v.variant_ref,'sku',v.sku,
 'options',v.options_map,'sourceRevision',v.revision,'objectRevision',o.revision,'sourceObservedAt',v.changed_at,'availableAt',r.available_at,
 'active',(a.id is not null),'offerRows',(select count(*) from hi.offer offer where (offer.customer_id,offer.channel,offer.object_id)=(o.customer_id,o.channel,o.id))) order by v.variant_ref))
from hi.variant v join hi.object o on (o.customer_id,o.channel,o.scope_id,o.id)=(v.customer_id,v.channel,v.scope_id,v.object_id)
join hi.object_revision r on (r.customer_id,r.channel,r.scope_id,r.object_id,r.revision)=(o.customer_id,o.channel,o.scope_id,o.id,o.revision)
left join hi.active_catalog_object a on (a.customer_id,a.channel,a.scope_id,a.id)=(o.customer_id,o.channel,o.scope_id,o.id)
where v.customer_id=9017 and v.channel='dtc' and v.live_product_id is not null and v.variant_ref in ('gid://shopify/ProductVariant/90171001','gid://shopify/ProductVariant/90172001');
rollback;
