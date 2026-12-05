set local lock_timeout = '5s';
-- Browser clients use the tenant-scoped API; granting direct writes would let a different tenant change a rewards destination.
alter table public.hommio_integration enable row level security;
revoke all on public.hommio_integration from public, anon, authenticated;
grant select,insert,update,delete on public.hommio_integration to service_role;
alter table public.hommio_integration add column toki_redemption_url text,
  add column toki_reauthorization_required boolean not null default false;
create table public.hommio_toki_oauth (
  customer_id bigint primary key references public.customer(id),
  shop_domain text not null, state_hash text, consumed boolean not null default false,
  valid_until timestamptz, started_at timestamptz, proposed_url text,
  refresh_owner text, refresh_until timestamptz
);
create table public.hommio_toki_membership (
  customer_id bigint not null references public.customer(id), shop_domain text not null,
  tier_id text not null, name text not null, is_active boolean not null,
  sort_order int, benefits jsonb not null check(jsonb_typeof(benefits)='array'),
  primary key(customer_id,shop_domain,tier_id)
);
alter table public.hommio_toki_oauth enable row level security;
alter table public.hommio_toki_membership enable row level security;
revoke all on public.hommio_toki_oauth,public.hommio_toki_membership from public,anon,authenticated;
grant select,insert,update,delete on public.hommio_toki_oauth,public.hommio_toki_membership to service_role;

create function public.hommio_toki_begin_auth(p_customer bigint,p_shop text,p_hash text,p_client text,p_secret text,p_url text)
returns void language plpgsql set search_path='' as $$
begin
  if p_hash !~ '^[0-9a-f]{64}$' or nullif(p_client,'') is null or nullif(p_secret,'') is null then
    raise exception 'Missing authorization details' using errcode='22023';
  end if;
  perform 1 from public.customer_shopify_config where customer_id=p_customer and lower(shop_domain)=p_shop and status='active' for share;
  if not found then raise exception 'Connect the same Shopify store first' using errcode='55000';end if;
  insert into public.hommio_toki_oauth(customer_id,shop_domain,state_hash,valid_until,started_at,proposed_url)
    values(p_customer,p_shop,p_hash,now()+interval '10 minutes',clock_timestamp(),p_url)
    on conflict(customer_id) do update set state_hash=excluded.state_hash,shop_domain=excluded.shop_domain,valid_until=excluded.valid_until,
      started_at=excluded.started_at,proposed_url=excluded.proposed_url,consumed=false;
  perform public.fc_vault_store_secret('HOMMIO_TOKI_PENDING_'||p_customer,jsonb_build_object('clientId',p_client,'clientSecret',p_secret)::text);
end $$;
create function public.hommio_toki_take_auth(p_customer bigint,p_hash text)
returns jsonb language plpgsql set search_path='' as $$
declare binding public.hommio_toki_oauth%rowtype; credentials jsonb; ref text:='HOMMIO_TOKI_PENDING_'||p_customer;
begin
  update public.hommio_toki_oauth set consumed=true where customer_id=p_customer and state_hash=p_hash
    and valid_until>now() and not consumed returning * into binding;
  if not found then return null;end if;
  credentials:=public.fc_vault_resolve_secret(ref)::jsonb;
  perform public.fc_vault_store_secret(ref,'{}');
  return credentials||jsonb_build_object('shop',binding.shop_domain);
end $$;

create function public.hommio_toki_save_tiers(p_customer bigint,p_shop text,p_tiers jsonb) returns void
language plpgsql set search_path='' as $$
begin
  if jsonb_typeof(p_tiers) is distinct from 'array' then raise exception 'Incomplete membership directory'; end if;
  update public.hommio_toki_membership set is_active=false where customer_id=p_customer and shop_domain=p_shop;
  insert into public.hommio_toki_membership(customer_id,shop_domain,tier_id,name,is_active,sort_order,benefits)
    select p_customer,p_shop,t.tier_id,t.name,t.is_active,t.sort_order,t.benefits from
      jsonb_to_recordset(p_tiers) as t(tier_id text,name text,is_active boolean,sort_order integer,benefits jsonb)
    on conflict(customer_id,shop_domain,tier_id) do update set name=excluded.name,is_active=excluded.is_active,sort_order=excluded.sort_order,benefits=excluded.benefits;
end $$;

create function public.hommio_toki_activate_oauth(p_customer bigint,p_shop text,p_provider_shop text,p_hash text,p_grant jsonb,p_tiers jsonb)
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
      toki_shop_domain=excluded.toki_shop_domain,toki_provider_shop_id=excluded.toki_provider_shop_id,toki_redemption_url=excluded.toki_redemption_url,
      toki_reauthorization_required=false;
  perform public.hommio_toki_save_tiers(p_customer,p_shop,p_tiers);
  update public.hommio_toki_oauth set state_hash=null,valid_until=null,refresh_owner=null,refresh_until=null where customer_id=p_customer;
end $$;

-- Only one process may rotate the refresh token. A reconnect invalidates the previous refresh lease.
create function public.hommio_toki_access(p_customer bigint,p_owner text,p_grant jsonb) returns jsonb
language plpgsql set search_path='' as $$
declare lease public.hommio_toki_oauth%rowtype; grant_value jsonb; ref text:='HOMMIO_TOKI_GRANT_'||p_customer;
begin
  select o.* into lease from public.hommio_toki_oauth o join public.hommio_integration i on i.customer_id=o.customer_id and i.provider='toki'
    join public.customer_shopify_config s on s.customer_id=o.customer_id and lower(s.shop_domain)=i.toki_shop_domain and s.status='active'
    where o.customer_id=p_customer and i.status='ready' and not i.toki_reauthorization_required and i.secret_ref='HOMMIO_TOKI_OAUTH_'||p_customer for update of o;
  if not found then raise exception 'Reconnect Toki for this store' using errcode='55000';end if;
  if p_grant is not null then
    if lease.refresh_owner is distinct from p_owner or nullif(p_grant->>'accessToken','') is null then raise exception 'Refresh superseded' using errcode='55000';end if;
    perform public.fc_vault_store_secret(ref,p_grant::text);
    perform public.fc_vault_store_secret('HOMMIO_TOKI_OAUTH_'||p_customer,p_grant->>'accessToken');
    update public.hommio_toki_oauth set refresh_owner=null,refresh_until=null where customer_id=p_customer;
    return jsonb_build_object('accessToken',p_grant->>'accessToken');
  end if;
  grant_value:=public.fc_vault_resolve_secret(ref)::jsonb;
  if (grant_value->>'expiresAt')::numeric>extract(epoch from clock_timestamp())*1000+30000 then
    return jsonb_build_object('accessToken',grant_value->>'accessToken');
  end if;
  if lease.refresh_until>clock_timestamp() then return null;end if;
  update public.hommio_toki_oauth set refresh_owner=p_owner,refresh_until=now()+interval '15 seconds' where customer_id=p_customer;
  return grant_value;
end $$;

-- Ignore a denial delivered after a concurrent reauthorization or a newer lease.
create function public.hommio_toki_reject_refresh(p_customer bigint,p_owner text) returns boolean
language plpgsql set search_path='' as $$
begin
  update public.hommio_toki_oauth set refresh_owner=null,refresh_until=null
    where customer_id=p_customer and refresh_owner=p_owner;
  if not found then return false;end if;
  update public.hommio_integration set toki_reauthorization_required=true
    where customer_id=p_customer and provider='toki' and status='ready' and secret_ref='HOMMIO_TOKI_OAUTH_'||p_customer;
  return found;
end $$;

create or replace function public.hommio_toki_identity(p_customer bigint,p_sn text,p_hash text) returns jsonb
language sql stable set search_path='' as $$
  select jsonb_build_object('shopper',s.shopify_customer_id,'secretRef',i.secret_ref,'shop',i.toki_shop_domain,
    'redemptionUrl',i.toki_redemption_url,'reauthorizationRequired',i.toki_reauthorization_required,'storefrontUrl',catalog.storefront_url,'walletPublished',catalog.wallet_published)
  from public.hommio_device_session s join public.hommio_integration i on i.customer_id=s.customer_id
  join public.customer_shopify_config store on store.customer_id=s.customer_id and store.status='active'
  left join public.hommio_toki_catalog catalog on (catalog.customer_id,catalog.shop_domain)=(i.customer_id,i.toki_shop_domain)
  where s.customer_id=p_customer and s.sn=p_sn and s.token_hash=p_hash and s.expires_at>now()
    and lower(s.shop_domain)=lower(store.shop_domain) and lower(s.shop_domain)=i.toki_shop_domain and i.provider='toki' and i.status='ready'
$$;
revoke all on function public.hommio_toki_begin_auth(bigint,text,text,text,text,text),public.hommio_toki_take_auth(bigint,text),
  public.hommio_toki_activate_oauth(bigint,text,text,text,jsonb,jsonb),public.hommio_toki_save_tiers(bigint,text,jsonb),
  public.hommio_toki_reject_refresh(bigint,text),public.hommio_toki_access(bigint,text,jsonb) from public,anon,authenticated;
grant execute on function public.hommio_toki_begin_auth(bigint,text,text,text,text,text),public.hommio_toki_take_auth(bigint,text),
  public.hommio_toki_activate_oauth(bigint,text,text,text,jsonb,jsonb),public.hommio_toki_save_tiers(bigint,text,jsonb),
  public.hommio_toki_reject_refresh(bigint,text),public.hommio_toki_access(bigint,text,jsonb) to service_role;

alter table public.hommio_integration add column toki_memberships_synced_at timestamptz;
create function public.hommio_toki_refresh_memberships(p_customer bigint,p_shop text,p_provider_shop text,p_checked timestamptz,p_started timestamptz,p_tiers jsonb)
returns void language plpgsql set search_path='' as $$
begin
  update public.hommio_integration i set toki_memberships_synced_at=p_started where i.customer_id=p_customer and i.provider='toki'
    and i.status='ready' and i.toki_shop_domain=p_shop and i.toki_provider_shop_id=p_provider_shop and i.checked_at=p_checked
    and (i.toki_memberships_synced_at is null or i.toki_memberships_synced_at<=p_started)
    and exists(select from public.customer_shopify_config s where s.customer_id=p_customer and lower(s.shop_domain)=p_shop and s.status='active');
  if not found then raise exception 'Membership sync superseded' using errcode='55000';end if;
  perform public.hommio_toki_save_tiers(p_customer,p_shop,p_tiers);
end $$;
revoke all on function public.hommio_toki_refresh_memberships(bigint,text,text,timestamptz,timestamptz,jsonb) from public,anon,authenticated;
grant execute on function public.hommio_toki_refresh_memberships(bigint,text,text,timestamptz,timestamptz,jsonb) to service_role;
