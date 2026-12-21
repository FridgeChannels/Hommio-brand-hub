-- Increment after hi foundation. Apply only to an isolated environment during P0-A.
begin;
alter table public.hommio_klaviyo_member_cache alter column email_hash drop not null;
alter table public.hommio_klaviyo_member_cache add column identity_basis jsonb;
alter table public.hommio_klaviyo_member_cache add constraint hommio_member_basis_check
  check ((identity_basis is null and email_hash is not null) or
         (jsonb_typeof(identity_basis)='array' and identity_basis is not null and email_hash is null));

create index external_identity_customer_locator on hi.external_identity(customer_id,channel,scope_id,remote_ref_locator)
  where provider='shopify' and id_namespace='customer' and revoked_at is null;

create function public.hommio_verified_klaviyo_identity(p_customer bigint,p_sn text,p_hash text)
returns jsonb language sql stable security definer set search_path='' as $$
  with session_scope as (
    select s.shop_domain, s.shopify_customer_id, s.expires_at as session_until,
      k.oauth_token_ref, k.segment_account_id, k.segment_synced_at, scope.scope_id, scope.account_ref as shop_account
    from public.hommio_device_session s
    join public.customer_shopify_config shop on (shop.customer_id,shop.shop_domain)=(s.customer_id,s.shop_domain) and shop.status='active'
    join public.customer_klaviyo_config k on (k.customer_id,k.segment_shop_domain)=(s.customer_id,s.shop_domain)
    join hi.scope scope on scope.customer_id=s.customer_id and scope.channel='dtc' and scope.scope_kind='store'
      and scope.provider='shopify' and scope.store_ref=s.shop_domain and scope.state='active'
    where (s.customer_id,s.sn,s.token_hash)=(p_customer,p_sn,p_hash) and s.expires_at>now()
      and s.shopify_customer_id ~ '^gid://shopify/Customer/[1-9][0-9]*$'
      and k.segment_synced_at>now()-interval '16 minutes'
  ), identities as not materialized (
    select i.*, c.secret_locator, c.expires_at as connection_until, c.grants_list
    from hi.external_identity i join hi.connection c on
      (c.customer_id,c.channel,c.scope_id,c.id,c.platform,c.account_ref)=(i.customer_id,i.channel,i.scope_id,i.connection_id,i.provider,i.account_ref)
    where i.customer_id=p_customer and i.channel='dtc' and i.available_at<=now() and i.verified_at<=now()
      and i.valid_from<=now() and (i.valid_to is null or i.valid_to>now()) and i.revoked_at is null
      and c.revoked_at is null and c.valid_from<=now() and (c.expires_at is null or c.expires_at>now())
  ), pairs as (
    select s.*, k.remote_ref_locator as profile_locator, k.person_id,
      jsonb_build_array(a.id,a.proof_ref,a.revision,k.id,k.proof_ref,k.revision,a.connection_id,k.connection_id) as identity_keys,
      least(s.session_until,s.segment_synced_at+interval '16 minutes',a.valid_to,k.valid_to,a.connection_until,k.connection_until,
            person.expires_at) as valid_until
    from session_scope s join identities a on a.scope_id=s.scope_id and a.provider='shopify' and a.id_namespace='customer'
      and a.account_ref=s.shop_account and a.remote_ref_locator=s.shopify_customer_id
    join hi.subject person on (person.customer_id,person.channel,person.scope_id,person.id)=(a.customer_id,a.channel,a.scope_id,a.person_id)
      and person.kind='person' and person.started_at<=now() and person.revoked_at is null and (person.expires_at is null or person.expires_at>now())
    join identities k on k.scope_id=a.scope_id and k.person_id=a.person_id and k.provider='klaviyo' and k.id_namespace='profile'
      and k.account_ref=s.segment_account_id and k.secret_locator=s.oauth_token_ref
      and k.grants_list @> array['segments:read','profiles:read'] and k.remote_ref_locator ~ '^/api/profiles/[A-Za-z0-9_-]{1,128}$'
    where not exists(select from identities other where other.scope_id=s.scope_id and other.provider='shopify'
      and other.account_ref=s.shop_account and other.id_namespace='customer' and other.remote_ref_locator=s.shopify_customer_id and other.id<>a.id)
      and not exists(select from identities other where other.scope_id=s.scope_id and other.provider='klaviyo'
        and other.account_ref=k.account_ref and other.id_namespace='profile' and other.remote_ref_locator=k.remote_ref_locator and other.id<>k.id)
  ), allowed as (
    select p.*, p.identity_keys || jsonb_build_array(auth.id,auth.revision) as basis,
      least(p.valid_until,auth.expires_at) as deadline, substr(p.profile_locator,length('/api/profiles/')+1) as profile_id
    from pairs p join lateral (
      select perm.* from hi.permission perm where perm.customer_id=p_customer and perm.channel='dtc' and perm.scope_id=p.scope_id
        and perm.subject_id=p.person_id and perm.purpose='klaviyo_membership' and perm.effective_at<=now() and perm.available_at<=now()
      order by perm.revision desc limit 1
    ) auth on auth.state='allow' and auth.revoked_at is null and auth.expires_at>now()
    where (select count(*) from pairs)=1 and (select count(*) from session_scope)=1
  )
  select jsonb_build_object('tokenRef',a.oauth_token_ref,'account',a.segment_account_id,'shop',a.shop_domain,
    'shopper',a.shopify_customer_id,'profileId',a.profile_id,'basis',a.basis,'started',statement_timestamp(),
    'segments',m.segments,'expiresAt',case when m.fetched_at is not null then
      floor(extract(epoch from least(a.deadline,m.fetched_at+interval '5 minutes'))*1000)::bigint end)
  from allowed a left join public.hommio_klaviyo_member_cache m on (m.customer_id,m.token_ref,m.account_id,m.shop_domain,m.shopper)=
    (p_customer,a.oauth_token_ref,a.segment_account_id,a.shop_domain,a.shopify_customer_id)
    and m.identity_basis=a.basis and m.profile_id=a.profile_id and m.fetched_at>now()-interval '5 minutes'
$$;

create function public.hommio_save_verified_klaviyo_membership(p_customer bigint,p_sn text,p_hash text,
  p_basis jsonb,p_profile text,p_segments text[],p_started timestamptz)
returns boolean language plpgsql security definer set search_path='' as $$
declare ident jsonb;
begin
  ident:=public.hommio_verified_klaviyo_identity(p_customer,p_sn,p_hash);
  if ident is null or ident->'basis' is distinct from p_basis or ident->>'profileId' is distinct from p_profile
    or p_segments is null or p_started is null or p_started>clock_timestamp() or p_started<now()-interval '5 minutes' then return false; end if;
  insert into public.hommio_klaviyo_member_cache as m(customer_id,token_ref,account_id,shop_domain,shopper,
    profile_id,segments,identity_basis,fetched_at)
    values(p_customer,ident->>'tokenRef',ident->>'account',ident->>'shop',ident->>'shopper',p_profile,p_segments,p_basis,p_started)
  on conflict(customer_id,token_ref,account_id,shop_domain,shopper) do update set profile_id=excluded.profile_id,
    segments=excluded.segments,identity_basis=excluded.identity_basis,email_hash=null,fetched_at=excluded.fetched_at
    where m.fetched_at<=excluded.fetched_at;
  return found;
end $$;
revoke all on function public.hommio_verified_klaviyo_identity(bigint,text,text),
 public.hommio_save_verified_klaviyo_membership(bigint,text,text,jsonb,text,text[],timestamptz) from public,anon,authenticated;
grant execute on function public.hommio_verified_klaviyo_identity(bigint,text,text),
 public.hommio_save_verified_klaviyo_membership(bigint,text,text,jsonb,text,text[],timestamptz) to service_role;
-- The public Banner RPC keeps its original demo overlay and Toki tier contract.
create or replace function public.hommio_verified_banner_personal_facts(p_customer bigint,p_channel text)
returns table(sn text,tags jsonb) language sql stable set search_path='' as $$
  with sessions as (
    select s.sn, s.token_hash, lower(s.shop_domain) as shop, s.shopify_customer_id as shopper
    from public.hommio_device_session s
    join public.customer_shopify_config cfg on cfg.customer_id=s.customer_id and cfg.status='active'
      and lower(cfg.shop_domain)=lower(s.shop_domain)
    where p_channel='dtc' and s.customer_id=p_customer and s.expires_at>now()
      and nullif(s.shopify_customer_id,'') is not null
  ), shoppers as (
    select s.sn, min(s.shop) as shop, min(s.shopper) as shopper, min(s.token_hash) as token_hash
    from sessions s group by s.sn having count(distinct (s.shop,s.shopper))=1
  ), available as materialized (
    select * from public.hommio_personal_options(p_customer, p_channel)
  ), tiers as (
    select distinct s.sn, jsonb_build_array(o.tier_id) as value
    from shoppers s join public.hommio_toki_tier_observation o
      on (o.customer_id, o.shop_domain, o.shopper) = (p_customer, s.shop, s.shopper)
    join public.hommio_integration i on (i.customer_id, i.provider, i.toki_shop_domain) = (p_customer, 'toki', s.shop)
      and i.status = 'ready' and not coalesce(i.toki_reauthorization_required, false)
      and i.checked_at is not distinct from o.connection_checked_at
    join available a on (a.key, a.id) = ('toki_tier', o.tier_id)
    where o.observed_at > now() - interval '1 day'
  ), cached as materialized (
    select distinct s.sn, s.token_hash
    from shoppers s join public.hommio_klaviyo_member_cache m
      on (m.customer_id,m.shop_domain,m.shopper)=(p_customer,s.shop,s.shopper)
      and m.identity_basis is not null and m.fetched_at>now()-interval '5 minutes'
  ), confirmed as materialized (
    select c.sn, public.hommio_verified_klaviyo_identity(p_customer,c.sn,c.token_hash)->'segments' as members
    from cached c
  ), segments as (
    select c.sn, jsonb_agg(distinct a.id order by a.id) as value
    from confirmed c join available a on a.key='klaviyo_segment' and c.members ? a.id group by c.sn
  )
  select coalesce(t.sn,k.sn),jsonb_strip_nulls(jsonb_build_object('toki_tier',t.value,'klaviyo_segment',k.value))
  from tiers t full join segments k using(sn)
$$;
commit;
