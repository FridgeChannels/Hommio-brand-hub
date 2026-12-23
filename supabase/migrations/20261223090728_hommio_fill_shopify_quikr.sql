-- Only the server may submit pages verified against Shopify's public primary domain.
create function public.hommio_fill_shopify_quikr(
  p_customer bigint, p_shop text, p_installed timestamptz, p_origin text, p_tag text, p_links jsonb
) returns integer language plpgsql set search_path='' as $$
declare
  filled integer;
begin
  if p_origin is null or p_origin !~ '^https://[a-z0-9.-]+[.][a-z]{2,}$'
     or nullif(trim(p_tag),'') is null then return 0; end if;
  perform 1 from public.customer_shopify_config
    where customer_id=p_customer and shop_domain=p_shop and installed_at=p_installed and status='active'
    for share;
  if not found then return 0; end if;
  perform 1 from public.hommio_tracking
    where customer_id=p_customer and channel='dtc' and tag=p_tag for share;
  if not found then return 0; end if;
  perform 1 from public.hommio_channel_content
    where customer_id=p_customer and channel='dtc' and storefront_grant_at=p_installed
      and (storefront_origin is null or (storefront_origin=p_origin and storefront_shop_domain=p_shop))
    for update;
  if not found then return 0; end if;

  insert into public.hommio_quikr_link as existing(customer_id,channel,shortcut,title,purpose,url)
    select p_customer,'dtc',slot,label,slot,p_links->>slot
    from (values ('subscription','My subscription'),('tracking','Track my order'),('support','Order help')) as service(slot,label)
    where starts_with(p_links->>slot,p_origin||'/')
      and substr(p_links->>slot,length(p_origin)+1) ~ '^/(pages|apps)/[a-z0-9_-]{1,255}/?$'
    on conflict (customer_id,channel,shortcut) do update set url=excluded.url
      where existing.url is null;
  get diagnostics filled = row_count;
  if filled>0 then
    -- The standard grant trigger also schedules the next verification.
    update public.hommio_channel_content set storefront_origin=p_origin,storefront_shop_domain=p_shop
      where customer_id=p_customer and channel='dtc' and storefront_origin is null;
  end if;
  return filled;
end $$;
revoke all on function public.hommio_fill_shopify_quikr(bigint,text,timestamptz,text,text,jsonb) from public,anon,authenticated;
grant execute on function public.hommio_fill_shopify_quikr(bigint,text,timestamptz,text,text,jsonb) to service_role;
notify pgrst,'reload schema';
