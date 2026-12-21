begin;
create or replace function hi.catalog_product_fields(p public.hommio_product) returns jsonb language sql stable set search_path='' as $$
 select jsonb_build_object('externalId',p.external_id,'title',p.title,'status',p.status,'handle',p.handle,'productType',p.product_type,
 'productTypes',p.product_types,'classifications',p.classifications,'tags',p.tags,'vendor',p.vendor,'brand',p.brand,'catalogSku',p.shopify_sku,
 'packSize',p.shopify_pack_size,'displayPrice',p.price,'currency',null,'inventory',null)
$$;
revoke all on function hi.catalog_product_fields(public.hommio_product) from public,anon,authenticated,service_role;
create or replace function hi.refresh_catalog_product(k bigint,ch text,sc uuid,product uuid)
returns jsonb language plpgsql set search_path='' as $$
declare
 p public.hommio_product; obj hi.object; source text; fields jsonb; fingerprint bytea;
 at_time timestamptz; withdrawn boolean;
begin
 -- Serializes processors for this source without locking consumer reads.
 if not pg_try_advisory_xact_lock(hashtextextended(concat_ws('/',k,ch,sc,product),5405)) then return '{"state":"busy"}'; end if;
 select p0.* into p from public.hommio_product p0 join hi.scope s on (s.customer_id,s.channel,s.scope_id,s.scope_kind)=(p0.customer_id,p0.channel,p0.source_scope_id,'store')
 where (p0.customer_id,p0.channel,p0.source_scope_id,p0.id)=(k,ch,sc,product) and ch='dtc' and s.state='active' for key share of p0;
 if p.id is null or p.external_id is null or p.external_id !~ '^gid://shopify/Product/[0-9]+$' then return '{"state":"unavailable"}'; end if;
 source:='shopify/'||p.external_id;
 if exists(select from hi.object o where (o.customer_id,o.channel,o.scope_id,o.kind,o.product_id)=(k,ch,sc,'product',p.id) and o.product_detached_at is null and o.origin_ref<>source) then
  return '{"state":"identity_conflict"}'; end if;
 fields:=hi.catalog_product_fields(p);
 fingerprint:=extensions.digest(fields::text,'sha256');
 select o.* into obj from hi.object o where (o.customer_id,o.channel,o.scope_id,o.kind,o.origin_ref)=(k,ch,sc,'product',source) and o.product_detached_at is null for update;
 if obj.id is not null and obj.product_id<>p.id then return '{"state":"identity_conflict"}'; end if;
 at_time:=clock_timestamp();withdrawn:=lower(coalesce(p.status,'')) in ('archived','draft');
 if obj.id is null then
  insert into hi.object(customer_id,channel,scope_id,kind,origin_ref,product_id,product_store_id,revision,source_digest,withdrawn_at)
  values(k,ch,sc,'product',source,p.id,sc,1,fingerprint,case when withdrawn then at_time end) returning * into obj;
 elsif obj.source_digest<>fingerprint then
  update hi.object set revision=revision+1,source_digest=fingerprint,approved_at=null,withdrawn_at=case when withdrawn then at_time end
  where (customer_id,channel,scope_id,id)=(k,ch,sc,obj.id) returning * into obj;
 else
  return jsonb_build_object('state',case when obj.withdrawn_at is null then 'observed' else 'withdrawn' end,'object',obj.id,'revision',obj.revision);
 end if;
 insert into hi.object_revision(customer_id,channel,scope_id,object_id,revision,source_digest,published_fields,available_at,withdrawn_at)
 values(k,ch,sc,obj.id,obj.revision,fingerprint,fields,at_time,obj.withdrawn_at);
 return jsonb_build_object('state',case when withdrawn then 'withdrawn' else 'observed' end,'object',obj.id,'revision',obj.revision);
end $$;
revoke all on function hi.refresh_catalog_product(bigint,text,uuid,uuid) from public,anon,authenticated,service_role;
commit;
