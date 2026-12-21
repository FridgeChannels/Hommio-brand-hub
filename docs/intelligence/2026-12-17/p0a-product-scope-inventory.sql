begin read only;
select jsonb_pretty(jsonb_build_object('brand',9017,'channel','dtc',
 'demoProducts',(select jsonb_agg(jsonb_build_object('id',p.id,'title',p.title,'sourceScope',p.source_scope_id,'externalId',p.external_id,
 'status',p.status,'price',p.price,'matchingCatalogUrl',p.url='https://hommio-p0a-demo.myshopify.com/products/'||p.handle) order by id)
 from public.hommio_product p where customer_id=9017 and channel='dtc'),
 'productUniqueIndexes',(select jsonb_agg(indexdef order by indexname) from pg_indexes where schemaname='public' and tablename='hommio_product' and indexdef like 'CREATE UNIQUE%'),
 'activeStores',(select count(*) from hi.scope where customer_id=9017 and channel='dtc' and scope_kind='store' and state='active'),
 'objects',(select count(*) from hi.object where customer_id=9017 and channel='dtc' and kind='product'),
 'variants',(select count(*) from hi.variant where customer_id=9017 and channel='dtc'),
 'attributes',(select count(*) from hi.attribute where customer_id=9017 and channel='dtc'),
 'offers',(select count(*) from hi.offer where customer_id=9017 and channel='dtc')
));
rollback;
