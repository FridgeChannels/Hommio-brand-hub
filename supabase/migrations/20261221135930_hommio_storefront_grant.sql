-- Only a new grant or an explicit verification starts the refresh schedule.
set local lock_timeout='3s';
alter table public.hommio_channel_content
  add column storefront_grant_at timestamptz,
  add column storefront_refresh_at timestamptz,
  add column storefront_previous jsonb;
create index hommio_storefront_due on public.hommio_channel_content(storefront_refresh_at)
  where storefront_refresh_at is not null;

create function public.hommio_storefront_binding() returns trigger
language plpgsql set search_path='' as $$
declare
  brand bigint;
  active boolean := false;
  keep_verified boolean := false;
begin
  if tg_op='DELETE' then
    brand:=old.customer_id;
  else
    brand:=new.customer_id;
    active:=new.status='active';
    if tg_op='UPDATE' then
      keep_verified:=active and old.status='active' and new.shop_domain=old.shop_domain
        and new.shopify_shop_id is not distinct from old.shopify_shop_id;
      if keep_verified and new.installed_at is not distinct from old.installed_at then return null; end if;
      if not active and old.status<>'active' then return null; end if;
    elsif not active then return null;
    end if;
  end if;
  if not keep_verified then
    update public.hommio_channel_content set
      storefront_previous=case when storefront_origin is null then storefront_previous else
        jsonb_build_object('shop',storefront_shop_domain,'origin',storefront_origin,'ended_at',now()) end,
      storefront_origin=null,storefront_shop_domain=null,storefront_grant_at=null,storefront_refresh_at=null
    where customer_id=brand and channel='dtc'
      and (storefront_grant_at is not null or storefront_refresh_at is not null or active
           or storefront_shop_domain=old.shop_domain);
  end if;
  if active and new.installed_at is not null then
    insert into public.hommio_channel_content(customer_id,channel,storefront_grant_at,storefront_refresh_at)
    values(brand,'dtc',new.installed_at,now())
    on conflict(customer_id,channel) do update set
      storefront_grant_at=excluded.storefront_grant_at,storefront_refresh_at=excluded.storefront_refresh_at;
  end if;
  return null;
end $$;
revoke all on function public.hommio_storefront_binding() from public,anon,authenticated;
create trigger hommio_storefront_binding after insert or delete or update of status,shop_domain,shopify_shop_id,installed_at
on public.customer_shopify_config for each row execute function public.hommio_storefront_binding();

-- Serialize a verified write with revoke/switch, including a reconnect of the same shop.
create function public.hommio_validate_storefront_grant() returns trigger
language plpgsql set search_path='' as $$
declare
  grant_row public.customer_shopify_config;
begin
  if new.storefront_origin is null then return new; end if;
  select * into grant_row from public.customer_shopify_config
    where customer_id=new.customer_id and status='active' for share;
  if found then
    if grant_row.shop_domain<>new.storefront_shop_domain or new.storefront_grant_at is null
       or grant_row.installed_at is distinct from new.storefront_grant_at then
      raise exception 'Storefront grant changed' using errcode='P0001';
    end if;
    new.storefront_refresh_at:=now()+interval '24 hours';
  elsif new.storefront_grant_at is not null or exists(
    select 1 from public.hommio_shopify_signin_settings s
      where s.customer_id=new.customer_id and s.shop_domain=new.storefront_shop_domain
  ) then
    raise exception 'Storefront grant ended' using errcode='P0001';
  end if;
  return new;
end $$;
revoke all on function public.hommio_validate_storefront_grant() from public,anon,authenticated;
create trigger hommio_validate_storefront_grant before insert or update of storefront_origin,storefront_shop_domain
on public.hommio_channel_content for each row execute function public.hommio_validate_storefront_grant();

-- Only quarantine the matching released grant. Independent public storefronts stay untouched.
update public.hommio_channel_content h set
  storefront_previous=jsonb_build_object('shop',storefront_shop_domain,'origin',storefront_origin,'ended_at',now()),
  storefront_shop_domain=null,storefront_origin=null
where channel='dtc' and storefront_origin is not null
  and exists(select 1 from public.hommio_shopify_signin_settings s
    where s.customer_id=h.customer_id and s.shop_domain=h.storefront_shop_domain)
  and not exists(select 1 from public.customer_shopify_config c where c.customer_id=h.customer_id and c.status='active');
notify pgrst,'reload schema';
