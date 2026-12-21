-- Local pilot. Preserve the published card schema and existing event IDs.
begin;
create index if not exists hi_route_card_slot on hi.route(customer_id,channel,sn,slot,starts_at);

create or replace function public.hommio_card_catalog_products(p_customer bigint,p_sn text,p_ids uuid[],p_include_inactive boolean default false)
returns table(id uuid,title text,url text,image_url text,price text,external_id text,quikr_source text,handle text,store jsonb)
language sql stable security definer set search_path='' as $$
with card as (
 select c.customer_id,c.sn from public.hommio_card_context(p_sn) c where c.channel='dtc' and c.customer_id=p_customer
), stores as materialized (
 select s.scope_id,s.store_ref,s.state,s.epoch from hi.scope s join card c using(customer_id)
 where s.channel='dtc' and s.provider='shopify' and s.scope_kind='store'
), routes as materialized (
 select r.id,r.scope_id,r.version,r.starts_at<=statement_timestamp() and (r.ends_at is null or r.ends_at>statement_timestamp()) as current
 from hi.route r join card c using(customer_id,sn) where r.channel='dtc' and r.slot='commerce.catalog'
), active_route as (select * from routes where current),
chosen as (
 select s.*,r.id as route_id,r.version from stores s left join active_route r using(scope_id)
 where s.state='active' and ((r.id is not null and (select count(*) from active_route)=1)
 or (not exists(select from routes) and (select count(*) from stores)=1))
)
select p.id,p.title,p.url,p.image_url,p.price,p.external_id,p.quikr_source,p.handle,
 jsonb_build_object('store_scope_id',s.scope_id,'scope_epoch',s.epoch::text,'route_id',s.route_id,'route_version',s.version::text,
    'store_ref',case when s.scope_id is not null then s.store_ref when p.quikr_source is not null then lower(cfg.shop_domain) end,
    'basis',case when s.route_id is not null then 'card_route' when s.scope_id is not null then 'single_verified_binding' else 'legacy_catalog' end)
from card c join public.hommio_product p on p.customer_id=c.customer_id and p.channel='dtc' and p.id=any(p_ids)
left join public.customer_shopify_config cfg on cfg.customer_id=c.customer_id and cfg.status='active'
left join chosen s on s.scope_id=p.source_scope_id and s.store_ref=lower(cfg.shop_domain)
where (p_include_inactive or coalesce(p.status,'active') not in ('draft','archived','unlisted'))
and ((s.scope_id is not null and (p.quikr_source is null or starts_with(p.quikr_source,'https://'||s.store_ref||'/')))
 or (not exists(select from stores) and not exists(select from routes) and p.source_scope_id is null and
 ((p.quikr_source is null and p.external_id not like 'gid://shopify/Product/%') or starts_with(p.quikr_source,'https://'||lower(cfg.shop_domain)||'/'))));
$$;

create or replace function public.hommio_record_card_catalog_event(p_customer bigint,p_sn text,p_id uuid,p_name text,p_properties jsonb,p_delivery_store jsonb)
returns text language plpgsql security definer set search_path='' as $$
declare
  saved public.hommio_event%rowtype;
  product uuid := (p_properties->>'product_id')::uuid;
  removing boolean := p_name='cart_remove' or (p_name='cart_quantity_change' and
      (p_properties->>'quantity_after')::numeric < (p_properties->>'quantity_before')::numeric);
begin
  if p_id is null or product is null or p_name not in ('cart_add','cart_quantity_change','cart_remove','product_impression','recommendation_click','purchase_cta_click')
    or p_properties ?| array['source','store','external_product_id'] then raise exception 'Invalid commerce event.'; end if;
  -- Resolve ownership and append in one statement snapshot. Concurrent retries preserve the first observation.
  insert into public.hommio_event(id,customer_id,channel,sn,name,occurred_at,properties)
    select p_id,p_customer,'dtc',p_sn,p_name,clock_timestamp(),p_properties ||
      jsonb_build_object('source','registered_card','store',p.store,'external_product_id',p.external_id)
    from public.hommio_card_catalog_products(p_customer,p_sn,array[product],removing) p
    where p_delivery_store is null or p.store=p_delivery_store
  on conflict(id) do nothing;
  if found then return 'recorded'; end if;
  select * into saved from public.hommio_event where id=p_id;
  if not found then return 'unavailable'; end if;
  if (saved.customer_id,saved.channel,saved.sn,saved.name) is not distinct from (p_customer,'dtc'::text,p_sn,p_name)
     and (saved.properties-'source'-'store'-'external_product_id')=p_properties and saved.properties ? 'store'
     and (p_delivery_store is null or saved.properties->'store'=p_delivery_store)
  then return 'duplicate'; end if;
  return 'conflict';
end $$;
revoke all on function public.hommio_card_catalog_products(bigint,text,uuid[],boolean),public.hommio_record_card_catalog_event(bigint,text,uuid,text,jsonb,jsonb)
 from public,anon,authenticated;
grant execute on function public.hommio_card_catalog_products(bigint,text,uuid[],boolean),public.hommio_record_card_catalog_event(bigint,text,uuid,text,jsonb,jsonb) to service_role;
commit;
