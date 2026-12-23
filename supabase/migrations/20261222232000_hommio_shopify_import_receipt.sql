-- Manual imports do not claim the daily job or change its counts.
alter table public.hommio_shopify_catalog_sync
  add column imported_at timestamptz,
  add column import_added integer,
  add column import_updated integer;

create function public.hommio_record_shopify_catalog_import(
  p_customer bigint, p_shop text, p_binding_updated_at timestamptz, p_added integer, p_updated integer
) returns timestamptz language plpgsql security definer set search_path = '' as $$
declare
  completed timestamptz;
begin
  if p_added is null or p_updated is null or p_added < 0 or p_updated < 0 or p_added + p_updated = 0 then
    raise exception 'Invalid product import counts';
  end if;
  perform 1 from public.customer_shopify_config cfg
    where cfg.customer_id=p_customer and cfg.status='active' and lower(cfg.shop_domain)=p_shop
      and cfg.updated_at is not distinct from p_binding_updated_at for share;
  if not found then raise exception 'Shopify binding changed'; end if;
  insert into public.hommio_shopify_catalog_sync(customer_id,shop_domain,imported_at,import_added,import_updated)
    values(p_customer,p_shop,clock_timestamp(),p_added,p_updated)
  on conflict (customer_id,shop_domain) do update set
    imported_at=clock_timestamp(),import_added=excluded.import_added,import_updated=excluded.import_updated
  returning imported_at into completed;
  return completed;
end $$;

create or replace function public.hommio_read_shopify_catalog_sync(p_customer_id bigint)
returns table (finished_at timestamptz, added integer, updated integer, removed integer)
language sql stable security definer set search_path = '' as $$
  select result.* from public.customer_shopify_config cfg
  join public.hommio_shopify_catalog_sync s
    on s.customer_id=cfg.customer_id and s.shop_domain=lower(cfg.shop_domain)
  cross join lateral (values
    (s.finished_at,s.added,s.updated,s.removed),
    (s.imported_at,s.import_added,s.import_updated,0)
  ) as result(completed,added,updated,removed)
  where cfg.customer_id=p_customer_id and cfg.status='active' and result.completed is not null
  order by result.completed desc limit 1
$$;

revoke all on function public.hommio_record_shopify_catalog_import(bigint,text,timestamptz,integer,integer)
  from public,anon,authenticated;
grant execute on function public.hommio_record_shopify_catalog_import(bigint,text,timestamptz,integer,integer) to service_role;
revoke all on function public.hommio_read_shopify_catalog_sync(bigint) from public,anon,authenticated;
grant execute on function public.hommio_read_shopify_catalog_sync(bigint) to service_role;
