set local lock_timeout = '5s';

-- A public page check can outlive the authorization that triggered it.
create function public.hommio_fill_toki_rewards(p_customer bigint,p_shop text,p_checked timestamptz,p_url text)
returns boolean language plpgsql set search_path='' as $$
begin
  if p_url is null or length(p_url)>2048 or p_url !~ '^https://[a-z0-9.-]+/pages/[a-z0-9_-]+$' then
    return false;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('hommio-points:'||p_customer,0));
  perform 1 from public.customer_shopify_config
    where customer_id=p_customer and lower(shop_domain)=p_shop and status='active' for share;
  if not found then return false; end if;
  update public.hommio_integration set toki_redemption_url=p_url
    where customer_id=p_customer and provider='toki' and toki_shop_domain=p_shop
      and status='ready' and not toki_reauthorization_required and checked_at=p_checked
      and toki_redemption_url is null;
  return found;
end $$;
revoke all on function public.hommio_fill_toki_rewards(bigint,text,timestamptz,text) from public,anon,authenticated;
grant execute on function public.hommio_fill_toki_rewards(bigint,text,timestamptz,text) to service_role;

-- Preserve a saved link across OAuth, including edits during the consent flow.
-- Explicit edits and clearing still use the settings endpoint.
create or replace function public.hommio_toki_activate_oauth(p_customer bigint,p_shop text,p_provider_shop text,p_hash text,p_grant jsonb,p_tiers jsonb)
returns void language plpgsql set search_path='' as $$
declare ticket public.hommio_toki_oauth%rowtype; previous public.hommio_integration%rowtype; ref text:='HOMMIO_TOKI_OAUTH_'||p_customer;
begin
  perform pg_advisory_xact_lock(hashtextextended('hommio-points:'||p_customer,0));
  select * into ticket from public.hommio_toki_oauth where customer_id=p_customer and state_hash=p_hash
    and consumed and shop_domain=p_shop and valid_until>now() for update;
  if not found then raise exception 'Authorization expired or replaced' using errcode='55000';end if;
  perform 1 from public.customer_shopify_config where customer_id=p_customer and lower(shop_domain)=p_shop and status='active' for share;
  if not found or nullif(p_provider_shop,'') is null or nullif(p_grant->>'refreshToken','') is null then
    raise exception 'Shop or grant changed' using errcode='55000';
  end if;
  select * into previous from public.hommio_integration where customer_id=p_customer and provider='toki' for update;
  if previous.checked_at>ticket.started_at or previous.toki_shop_domain<>p_shop or previous.toki_provider_shop_id<>p_provider_shop then
    raise exception 'Existing loyalty connection changed' using errcode='55000';
  end if;
  perform public.hommio_select_points_provider(p_customer,'toki');
  perform public.fc_vault_store_secret('HOMMIO_TOKI_GRANT_'||p_customer,p_grant::text);
  perform public.fc_vault_store_secret(ref,p_grant->>'accessToken');
  insert into public.hommio_integration(customer_id,provider,status,secret_ref,checked_at,toki_shop_domain,toki_provider_shop_id,toki_redemption_url)
    values(p_customer,'toki','ready',ref,clock_timestamp(),p_shop,p_provider_shop,ticket.proposed_url)
    on conflict(customer_id,provider) do update set status='ready',secret_ref=excluded.secret_ref,checked_at=excluded.checked_at,
      toki_shop_domain=excluded.toki_shop_domain,toki_provider_shop_id=excluded.toki_provider_shop_id,toki_redemption_url=coalesce(previous.toki_redemption_url,excluded.toki_redemption_url),
      toki_reauthorization_required=false;
  perform public.hommio_toki_save_tiers(p_customer,p_shop,p_tiers);
  update public.hommio_toki_oauth set state_hash=null,valid_until=null,refresh_owner=null,refresh_until=null where customer_id=p_customer;
end $$;
