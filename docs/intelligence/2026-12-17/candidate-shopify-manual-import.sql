-- Requires the parallel four-column index and store resolver in candidate-shopify-catalog-stores.sql.
begin;
create or replace function public.hommio_import_shopify_catalog(
  p_customer bigint, p_shop text, p_binding_updated_at timestamptz, p_products jsonb
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
  store_id uuid;
  item jsonb;
  product public.hommio_product%rowtype;
  previous public.hommio_product%rowtype;
  updated_count integer := 0;
  total integer;
begin
  if jsonb_typeof(p_products) is distinct from 'array' then raise exception 'Expected an array of selected products.'; end if;
  total := jsonb_array_length(p_products);
  if total <> (select count(distinct value->>'external_id') from jsonb_array_elements(p_products)) then
    raise exception 'Select each product from the current preview once.';
  end if;

  perform from public.customer_shopify_config cfg
    where cfg.customer_id=p_customer and cfg.status='active' and lower(cfg.shop_domain)=p_shop
      and cfg.updated_at=p_binding_updated_at for update;
  if not found then raise exception 'The Shopify connection changed. Review the current store before importing.'; end if;
  store_id := hi.shopify_catalog_write_scope(p_customer,p_shop);

  for item in select value from jsonb_array_elements(p_products) order by value->>'external_id' loop
    -- JSON can supply source attributes only. Tenant, shop and SQL row identity come from the locked binding.
    product := jsonb_populate_record(null::public.hommio_product, item);
    if product.external_id !~ '^gid://shopify/Product/[0-9]+$'
      or product.status is null or product.status not in ('active','archived')
      or product.title is null or starts_with(product.quikr_source,'https://'||p_shop||'/products/') is not true then
      raise exception 'Selected product does not match the Shopify preview.';
    end if;
    if store_id is not null and exists(select from public.hommio_product p where p.customer_id=p_customer
      and p.channel='dtc' and p.external_id=product.external_id and p.source_scope_id is null
      and (p.quikr_source is null or starts_with(p.quikr_source,'https://'||p_shop||'/'))) then
      raise exception 'Resolve existing product store ownership before importing.';
    end if;
    select * into previous from public.hommio_product p where p.customer_id=p_customer and p.channel='dtc'
      and p.external_id=product.external_id and p.source_scope_id is not distinct from store_id for update;
    if found then
      if store_id is null and starts_with(previous.quikr_source,'https://'||p_shop||'/') is not true then
        raise exception 'Existing product has no verified source in the current store.';
      end if;
      if previous.status is distinct from 'draft' then updated_count := updated_count+1; end if;
    end if;

    insert into public.hommio_product as saved(customer_id,channel,source_scope_id,external_id,title,tags,url,
      handle,product_type,vendor,status,image_url,price,shopify_sku,shopify_pack_size,quikr_details,quikr_source,
      shopify_source_fields,catalog_saved_at)
    values(p_customer,'dtc',store_id,product.external_id,product.title,coalesce(product.tags,'{}'),product.url,
      product.handle,product.product_type,product.vendor,product.status,product.image_url,product.price,product.shopify_sku,
      product.shopify_pack_size,coalesce(product.quikr_details,'{}'),product.quikr_source,jsonb_build_object('url',product.url),now())
    on conflict(customer_id,channel,source_scope_id,external_id) do update set
      title=excluded.title, url=coalesce(saved.url,excluded.url), handle=excluded.handle,
      product_type=excluded.product_type, vendor=excluded.vendor, status=excluded.status, image_url=excluded.image_url,
      price=excluded.price, shopify_sku=excluded.shopify_sku,
      shopify_pack_size=case when item ? 'shopify_pack_size' then excluded.shopify_pack_size else saved.shopify_pack_size end,
      quikr_details=excluded.quikr_details, quikr_source=excluded.quikr_source,
      shopify_source_fields=excluded.shopify_source_fields, catalog_saved_at=excluded.catalog_saved_at;
  end loop;
  if total > 0 then perform public.hommio_refresh_dtc_featured_catalog(p_customer,p_products); end if;
  return jsonb_build_object('count',total,'added',total-updated_count,'updated',updated_count);
end $$;
revoke all on function public.hommio_import_shopify_catalog(bigint,text,timestamptz,jsonb) from public, anon, authenticated;
grant execute on function public.hommio_import_shopify_catalog(bigint,text,timestamptz,jsonb) to service_role;
commit;
