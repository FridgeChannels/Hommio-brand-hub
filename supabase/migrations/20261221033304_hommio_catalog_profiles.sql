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
-- Only a complete, store-verified product snapshot may retire variants. A retry cannot resurrect them.
create table hi.catalog_profile_cursor(
 customer_id bigint not null, channel text not null check(channel='dtc'), scope_id uuid not null, product_id uuid not null,
 observed_at timestamptz not null, primary key(customer_id,channel,scope_id,product_id),
 foreign key(product_id,customer_id,channel,scope_id) references public.hommio_product(id,customer_id,channel,source_scope_id) on delete cascade
);
alter table hi.catalog_profile_cursor enable row level security;
revoke all on hi.catalog_profile_cursor from public,anon,authenticated,service_role;

create function public.hommio_apply_product_profiles(p_customer bigint,p_shop text,p_observed timestamptz,p_rows jsonb)
returns int language plpgsql security definer set search_path='' as $$
declare
 sc uuid; row_in jsonb; variant jsonb; item public.hommio_product; old record; outcome jsonb;
 total int:=0; version_no bigint;
begin
 if p_observed is null or not isfinite(p_observed) or p_observed>clock_timestamp() or
    jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows)>25 or
    not exists(select from public.customer_shopify_config where customer_id=p_customer and shop_domain=p_shop and status='active' for share)
 then raise exception 'Invalid snapshot or store' using errcode='22023';end if;
 select scope_id into strict sc from hi.scope where customer_id=p_customer and channel='dtc' and provider='shopify'
  and scope_kind='store' and state='active' and store_ref=p_shop for share;
 for row_in in select value from jsonb_array_elements(p_rows) order by value->>'gid' loop
  if not coalesce(row_in->>'gid' ~ '^gid://shopify/Product/[0-9]+$',false) or jsonb_typeof(row_in->'variants') is distinct from 'array'
   or (select count(distinct x->>'ref') from jsonb_array_elements(row_in->'variants') x)<>jsonb_array_length(row_in->'variants')
   then raise exception 'Invalid catalog evidence' using errcode='22023';end if;
  select * into item from public.hommio_product where customer_id=p_customer and channel='dtc'
    and external_id=row_in->>'gid' and status='active' and (source_scope_id is null or source_scope_id=sc) for update;
  if not found then continue;end if;
  if item.source_scope_id is null then
   update public.hommio_product set source_scope_id=sc where id=item.id and source_scope_id is null;
  end if;
  insert into hi.catalog_profile_cursor as c values(p_customer,'dtc',sc,item.id,p_observed)
   on conflict(customer_id,channel,scope_id,product_id) do update set observed_at=excluded.observed_at
   where c.observed_at<excluded.observed_at;
  if not found then continue;end if;
  outcome:=hi.refresh_catalog_product(p_customer,'dtc',sc,item.id);
  if outcome->>'state' is distinct from 'observed' then raise exception 'Catalog revision conflict';end if;
  for variant in select value from jsonb_array_elements(row_in->'variants') order by value->>'ref' loop
    select v.revision,v.sku,v.options_map,o.withdrawn_at into old from hi.variant v join hi.object o
      on (o.customer_id,o.channel,o.scope_id,o.id)=(v.customer_id,v.channel,v.scope_id,v.object_id)
      where v.customer_id=p_customer and v.channel='dtc' and v.scope_id=sc and v.live_product_id=item.id
      and v.variant_ref=variant->>'ref';
    if found and old.withdrawn_at is null and old.sku is not distinct from variant->>'sku' and old.options_map=variant->'options' then continue;end if;
    version_no:=coalesce(old.revision,0)+1;
    outcome:=hi.observe_catalog_variant(p_customer,sc,item.id,variant->>'ref',version_no,p_observed,
      variant->>'sku',variant->'options','active');
    if outcome->>'state' is distinct from 'observed' then raise exception 'Invalid or conflicting variant';end if;
  end loop;
  for old in select v.* from hi.variant v join hi.object o
    on (o.customer_id,o.channel,o.scope_id,o.id)=(v.customer_id,v.channel,v.scope_id,v.object_id)
    where v.customer_id=p_customer and v.channel='dtc' and v.scope_id=sc and v.live_product_id=item.id and o.withdrawn_at is null
    and not exists(select from jsonb_array_elements(row_in->'variants') x where x->>'ref'=v.variant_ref) loop
    outcome:=hi.observe_catalog_variant(p_customer,sc,item.id,old.variant_ref,old.revision+1,p_observed,old.sku,old.options_map,'archived');
    if outcome->>'state' is distinct from 'withdrawn' then raise exception 'Variant withdrawal conflict';end if;
  end loop;
  total:=total+1;
 end loop;
 return total;
end $$;
revoke all on function public.hommio_apply_product_profiles(bigint,text,timestamptz,jsonb) from public,anon,authenticated;
grant execute on function public.hommio_apply_product_profiles(bigint,text,timestamptz,jsonb) to service_role;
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
 select jsonb_build_object('catalogRevision',r.revision,'catalog',(select rev.published_fields from hi.object_revision rev
   where (rev.customer_id,rev.channel,rev.scope_id,rev.object_id,rev.revision)=(r.customer_id,r.channel,r.scope_id,r.id,r.revision)),'variants',coalesce((select jsonb_agg(jsonb_build_object('sku',v.sku,'reference',v.variant_ref,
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
