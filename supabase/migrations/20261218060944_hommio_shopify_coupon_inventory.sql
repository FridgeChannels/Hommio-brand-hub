-- Only a complete, authenticated Shopify read may reconcile inventory. Manual
-- holds and redemptions must survive subsequent refreshes, including extensions.
alter table public.fc_coupon_code add column shopify_sync_block text
  check (shopify_sync_block in ('removed','spent'));

create or replace function public.hommio_refresh_shopify_coupons(p_customer_id bigint, p_coupons jsonb)
returns void
language plpgsql security invoker set search_path = ''
as $$
declare
  item record;
  v_limit integer;
  v_shared boolean;
  v_exhausted boolean;
  v_codes jsonb;
begin
  for item in
    select c.id, c.external_id, c.campaign_id, d.starts_at, d.ends_at, d.status, d.display, d.inventory
    from jsonb_to_recordset(p_coupons) d(
      coupon_id uuid, external_id text, starts_at timestamptz, ends_at timestamptz,
      status text, display jsonb, inventory jsonb
    )
    join public.hommio_coupon c on c.customer_id = p_customer_id and c.id = d.coupon_id
      and c.channel = 'dtc' and c.source = 'shopify' and c.external_id = d.external_id
    where d.external_id ~ '^gid://shopify/Discount(Code)?Node/[0-9]+$' and d.status is not null
    order by c.id for update of c
  loop
    update public.hommio_coupon c
      set starts_at=item.starts_at, ends_at=item.ends_at, status=item.status, synced_at=now()
      where c.customer_id=p_customer_id and c.id=item.id
        and (c.starts_at,c.ends_at,c.status) is distinct from (item.starts_at,item.ends_at,item.status);
    if item.display is not null then
      insert into public.hommio_shopify_coupon_display as saved(coupon_id,customer_id,display)
      values (item.id,p_customer_id,item.display)
      on conflict (coupon_id) do update set display=excluded.display
        where saved.customer_id=p_customer_id and saved.display is distinct from excluded.display;
    end if;

    -- Older clients may still send a display-only snapshot.
    update public.fc_coupon_campaign f
      set starts_at=item.starts_at, ends_at=item.ends_at,
        status=case when item.status='active' then 'active' else 'paused' end, updated_at=now()
      where f.customer_id=p_customer_id and f.shopify_discount_node_id=item.external_id
        and (f.campaign_id=item.campaign_id or item.campaign_id is null)
        and (f.starts_at,f.ends_at,f.status) is distinct from
          (item.starts_at,item.ends_at,case when item.status='active' then 'active' else 'paused' end);

    if item.inventory is null or item.campaign_id is null then continue; end if;
    v_codes := item.inventory->'codes';
    v_limit := (item.inventory->>'limit')::integer;
    v_exhausted := v_limit is not null and (item.inventory->>'used')::integer >= v_limit;
    if jsonb_typeof(v_codes) is distinct from 'array' or (item.inventory->>'used')::integer is null
       or exists (select 1 from jsonb_to_recordset(v_codes) r(id text,code text,"asyncUsageCount" integer)
          where nullif(trim(r.id),'') is null or nullif(trim(r.code),'') is null or r."asyncUsageCount" is null) then
      raise exception 'incomplete_shopify_inventory';
    end if;

    -- Lock the same issuer as the wallet. Keep the distribution mode of custom FC campaigns.
    select case when f.campaign_key ~ '^camp_[a-z0-9]+$' then f.distribution_mode='shared_code'
                else coalesce(v_limit>1,false) end
      into v_shared from public.fc_coupon_campaign f
      where f.customer_id=p_customer_id and f.campaign_id=item.campaign_id
        and f.shopify_discount_node_id=item.external_id for update;
    if not found then raise exception 'shopify_coupon_code_conflict'; end if;
    update public.fc_coupon_campaign f
      set shopify_usage_limit=v_limit, once_per_customer=(item.inventory->>'once')::boolean,
        distribution_mode=case when v_shared then 'shared_code' else 'unique_pool' end, updated_at=now()
      where f.customer_id=p_customer_id and f.campaign_id=item.campaign_id
        and (f.shopify_usage_limit,f.once_per_customer,f.distribution_mode) is distinct from
          (v_limit,(item.inventory->>'once')::boolean,case when v_shared then 'shared_code' else 'unique_pool' end);

    -- A removed Shopify code can no longer be offered. Never delete history.
    update public.fc_coupon_code k set status='disabled', shopify_sync_block='removed'
      where k.customer_id=p_customer_id and k.campaign_id=item.campaign_id
        and k.shopify_discount_node_id=item.external_id and k.shopify_redeem_code_id is not null
        and k.status='available' and not exists (
          select from jsonb_to_recordset(v_codes) r(id text,code text)
          where r.id=k.shopify_redeem_code_id and r.code=k.code
        );
    if item.status='expired' then continue; end if;

    -- Shopify codes are unique within a store. Abort the entire transaction
    -- rather than claiming a code attached to another discount.
    if exists (
      select from jsonb_to_recordset(v_codes) r(id text,code text)
      join public.fc_coupon_code k on k.customer_id=p_customer_id and lower(k.code)=lower(r.code)
      where k.campaign_id<>item.campaign_id or k.code<>r.code
        or (k.shopify_discount_node_id is not null and k.shopify_discount_node_id<>item.external_id)
        or (k.shopify_redeem_code_id is not null and k.shopify_redeem_code_id<>r.id)
    ) then raise exception 'shopify_coupon_code_conflict'; end if;

    with incoming as (
      select r.id,r.code, v_exhausted or (not v_shared and r."asyncUsageCount">0) as spent
        from jsonb_to_recordset(v_codes) r(id text,code text,"asyncUsageCount" integer)
    )
    insert into public.fc_coupon_code as k
      (customer_id,campaign_id,code,shopify_discount_node_id,shopify_redeem_code_id,
       usage_mode,status,expires_at,shopify_sync_block)
      select p_customer_id,item.campaign_id,r.code,item.external_id,r.id,
        case when v_shared then 'shared' else 'unique' end,
        case when r.spent then 'disabled' else 'available' end,item.ends_at,
        case when r.spent then 'spent' end from incoming r order by r.code
      on conflict (customer_id,code) do update set
        shopify_discount_node_id=excluded.shopify_discount_node_id,
        shopify_redeem_code_id=excluded.shopify_redeem_code_id,
        usage_mode=excluded.usage_mode,status=excluded.status,expires_at=excluded.expires_at,
        shopify_sync_block=excluded.shopify_sync_block
      where k.campaign_id=excluded.campaign_id and
        (k.status='available' or (k.status='disabled' and k.shopify_sync_block is not null))
        and (k.shopify_discount_node_id,k.shopify_redeem_code_id,k.usage_mode,k.status,k.expires_at,k.shopify_sync_block)
          is distinct from (excluded.shopify_discount_node_id,excluded.shopify_redeem_code_id,
            excluded.usage_mode,excluded.status,excluded.expires_at,excluded.shopify_sync_block);
  end loop;
end;
$$;

create or replace function public.hommio_import_shopify_coupons(p_customer_id bigint, p_coupons jsonb)
returns integer
language plpgsql security invoker set search_path = ''
as $$
declare
  imported integer;
  matched jsonb;
begin
  insert into public.hommio_coupon (customer_id,channel,source,external_id,title,campaign_id,starts_at,ends_at,status,enabled)
  select p_customer_id,'dtc','shopify',d.external_id,d.title,d.campaign_id,d.starts_at,d.ends_at,d.status,false
    from jsonb_to_recordset(p_coupons) d(external_id text,title text,campaign_id uuid,starts_at timestamptz,ends_at timestamptz,status text)
    join public.fc_coupon_campaign f on f.campaign_id=d.campaign_id and f.customer_id=p_customer_id
      and f.shopify_discount_node_id=d.external_id
    on conflict (customer_id,source,external_id) do nothing;
  get diagnostics imported = row_count;

  select jsonb_agg(d || jsonb_build_object('coupon_id',c.id,'display',d->'shopify_display'))
    into matched from jsonb_array_elements(p_coupons) d
    join public.hommio_coupon c on c.customer_id=p_customer_id and c.channel='dtc'
      and c.source='shopify' and c.external_id=d->>'external_id' and c.campaign_id=(d->>'campaign_id')::uuid
    join public.fc_coupon_campaign f on f.customer_id=c.customer_id and f.campaign_id=c.campaign_id
      and f.shopify_discount_node_id=c.external_id;
  perform public.hommio_refresh_shopify_coupons(p_customer_id,matched);
  return imported;
end;
$$;
