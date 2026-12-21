begin;
-- Only the backend reads this view. Bind the drawer to the row it actually displayed.
create or replace view public.hommio_dtc_catalog_editor with (security_invoker=true) as
select p.*, p.xmin::text as edit_version,
  case when p.quikr_source is not null or p.external_id like 'gid://shopify/Product/%' then lower(cfg.shop_domain) end as edit_shop,
  case when p.quikr_source is not null or p.external_id like 'gid://shopify/Product/%' then cfg.updated_at end as edit_binding
from public.hommio_product p
left join public.customer_shopify_config cfg on cfg.customer_id=p.customer_id and cfg.status='active'
where p.channel='dtc' and p.status is distinct from 'draft'
  and ((p.quikr_source is null and p.external_id not like 'gid://shopify/Product/%' and p.source_scope_id is null)
    or starts_with(p.quikr_source,'https://'||lower(cfg.shop_domain)||'/'));
revoke all on public.hommio_dtc_catalog_editor from public,anon,authenticated;
grant select on public.hommio_dtc_catalog_editor to service_role;

create or replace function public.hommio_edit_dtc_catalog_product(
  p_customer bigint,p_external text,p_id uuid,p_version text,p_shop text,p_binding timestamptz,
  p_title text,p_tags text[],p_url text
) returns uuid language plpgsql security definer set search_path='' as $$
declare
  store_id uuid;
  edited uuid;
begin
  if nullif(trim(p_title),'') is null or p_tags is null then raise exception 'Enter a product name and tags.'; end if;
  if p_shop is not null then
    -- All catalog writers take the binding lock before product and publication locks.
    perform from public.customer_shopify_config cfg where cfg.customer_id=p_customer and cfg.status='active'
      and lower(cfg.shop_domain)=p_shop and cfg.updated_at=p_binding for update;
    if not found then raise exception 'Store connection changed. Reopen the product.' using errcode='P0002'; end if;
    store_id := hi.shopify_catalog_write_scope(p_customer,p_shop);
  end if;
  update public.hommio_product p set title=p_title,tags=p_tags,url=coalesce(p_url,p.url),catalog_saved_at=clock_timestamp()
  where p.customer_id=p_customer and p.channel='dtc' and p.id=p_id and p.external_id=p_external
    and p.xmin::text=p_version and p.status is distinct from 'draft' and
    ((p_shop is null and p_binding is null and p.quikr_source is null and p.source_scope_id is null and p.external_id not like 'gid://shopify/Product/%')
      or (p_shop is not null and starts_with(p.quikr_source,'https://'||p_shop||'/')
        and (p.source_scope_id is null or p.source_scope_id=store_id)))
  returning p.id into edited;
  if not found then raise exception 'Product changed or is unavailable. Reopen the product.' using errcode='P0002'; end if;
  perform public.hommio_save_dtc_featured_rule(p_customer);
  return edited;
end $$;
revoke all on function public.hommio_edit_dtc_catalog_product(bigint,text,uuid,text,text,timestamptz,text,text[],text) from public,anon,authenticated;
grant execute on function public.hommio_edit_dtc_catalog_product(bigint,text,uuid,text,text,timestamptz,text,text[],text) to service_role;
commit;
