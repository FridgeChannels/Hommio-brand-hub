begin;
create or replace function hi.observe_catalog_variant(k bigint,store uuid,product uuid,ref text,source_version bigint,
 source_time timestamptz,sku_value text,options jsonb,catalog_status text) returns jsonb language plpgsql set search_path='' as $$
declare parent_result jsonb; parent uuid; obj hi.object; v hi.variant; fields jsonb; digest bytea; time_now timestamptz; state text;
begin
 if ref is null or ref !~ '^gid://shopify/ProductVariant/[0-9]+$' or source_version is null or source_version<1
 or source_time is null or source_time>clock_timestamp() or catalog_status is null or catalog_status not in ('active','archived','draft')
 or jsonb_typeof(options) is distinct from 'object' or length(sku_value)>255 then return '{"state":"invalid"}'; end if;
 if exists(select from jsonb_each(options) i where jsonb_typeof(i.value)<>'string' or btrim(i.key)='' or length(i.key)>255
 or btrim(i.value#>>'{}')='' or length(i.value#>>'{}')>1024) then return '{"state":"invalid"}'; end if;
 if not pg_try_advisory_xact_lock(hashtextextended(concat_ws('/',k,store,ref),5405)) then return '{"state":"busy"}'; end if;
 parent_result:=hi.refresh_catalog_product(k,'dtc',store,product);
 if parent_result->>'state' not in ('observed','withdrawn') then return parent_result; end if;
 parent:=(parent_result->>'object')::uuid;
 fields:=jsonb_build_object('externalId',ref,'sku',sku_value,'options',options,'status',catalog_status,'sourceRevision',source_version);
 digest:=extensions.digest(fields::text,'sha256');
 state:=case when catalog_status='active' then 'observed' else 'withdrawn' end;
 select o.* into obj from hi.object o where (o.customer_id,o.channel,o.scope_id,o.kind,o.origin_ref)=(k,'dtc',store,'variant','shopify/'||ref)
 and o.product_detached_at is null for update;
 if obj.id is not null then
  if obj.parent_id<>parent or obj.product_id<>product then return '{"state":"identity_conflict"}'; end if;
  select vv.* into strict v from hi.variant vv where (vv.customer_id,vv.channel,vv.scope_id,vv.object_id)=(k,'dtc',store,obj.id);
  if v.revision>source_version then return '{"state":"stale"}'; end if;
  if v.revision=source_version then
   if digest<>obj.source_digest then return '{"state":"revision_conflict"}'; end if;
   return jsonb_build_object('state',state,'object',obj.id,'revision',obj.revision,'sourceRevision',source_version);
  end if;
 end if;
 time_now:=clock_timestamp();
 if obj.id is null then
  insert into hi.object(customer_id,channel,scope_id,kind,origin_ref,product_id,product_store_id,parent_id,revision,source_digest,withdrawn_at)
  values(k,'dtc',store,'variant','shopify/'||ref,product,store,parent,1,digest,case when state='withdrawn' then time_now end) returning * into obj;
  insert into hi.variant(customer_id,channel,scope_id,object_id,variant_ref,sku,options_map,revision,changed_at,product_id)
  values(k,'dtc',store,obj.id,ref,sku_value,options,source_version,source_time,product);
 else
  update hi.object set revision=revision+1,source_digest=digest,approved_at=null,withdrawn_at=case when state='withdrawn' then time_now end
  where (customer_id,channel,scope_id,id)=(k,'dtc',store,obj.id) returning * into obj;
  update hi.variant set sku=sku_value,options_map=options,revision=source_version,changed_at=source_time where (customer_id,channel,scope_id,id)=(k,'dtc',store,v.id);
 end if;
 insert into hi.object_revision(customer_id,channel,scope_id,object_id,revision,source_digest,published_fields,available_at,withdrawn_at)
 values(k,'dtc',store,obj.id,obj.revision,digest,fields||jsonb_build_object('sourceObservedAt',source_time),time_now,obj.withdrawn_at);
 return jsonb_build_object('state',state,'object',obj.id,'revision',obj.revision,'sourceRevision',source_version);
end $$;
revoke all on function hi.observe_catalog_variant(bigint,uuid,uuid,text,bigint,timestamptz,text,jsonb,text) from public,anon,authenticated,service_role;
commit;
