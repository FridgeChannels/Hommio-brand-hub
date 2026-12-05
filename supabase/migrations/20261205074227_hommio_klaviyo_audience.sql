-- A lease is tied to one grant and one active Shopify store. Publish only complete directories.
alter table public.customer_klaviyo_config
  add column segment_account_id text,
  add column segment_shop_domain text,
  add column segment_synced_at timestamptz,
  add column segment_next_at timestamptz not null default now(),
  add column segment_run_id uuid,
  add column segment_sync_status text not null default 'pending'
    check (segment_sync_status in ('pending','running','ready','retry','authorization','shop_mismatch')),
  add column segment_count integer;
create index hommio_klaviyo_due on public.customer_klaviyo_config(segment_next_at) where oauth_token_ref is not null;

-- References to the merchant grant, lease and confirmed shop are server-only.
alter table public.customer_klaviyo_config enable row level security;
revoke all on table public.customer_klaviyo_config from public,anon,authenticated;
grant select,insert,update,delete on table public.customer_klaviyo_config to service_role;
create policy hommio_klaviyo_config_service on public.customer_klaviyo_config
  for all to service_role using (true) with check (true);

-- FC retains its historical segment mirror. This immutable-in-between-syncs
-- directory is the provider response for the current grant and successful run.
create table public.hommio_klaviyo_directory_snapshot (
 customer_id bigint primary key references public.customer_klaviyo_config(customer_id) on delete cascade,
 token_ref text not null,account_id text not null,shop_domain text not null,synced_at timestamptz not null,
 entries jsonb not null check(jsonb_typeof(entries)='array')
);
alter table public.hommio_klaviyo_directory_snapshot enable row level security;
revoke all on table public.hommio_klaviyo_directory_snapshot from public,anon,authenticated;
grant select,insert,update,delete on table public.hommio_klaviyo_directory_snapshot to service_role;
create policy hommio_klaviyo_directory_service on public.hommio_klaviyo_directory_snapshot
  for all to service_role using (true) with check (true);

create table public.hommio_klaviyo_member_cache (
  customer_id bigint not null references public.customer_klaviyo_config(customer_id) on delete cascade,
  token_ref text not null, account_id text not null, shop_domain text not null, shopper text not null,
  email_hash text not null, profile_id text not null, segments text[] not null, fetched_at timestamptz not null,
  primary key(customer_id,token_ref,account_id,shop_domain,shopper)
);
alter table public.hommio_klaviyo_member_cache enable row level security;
revoke all on public.hommio_klaviyo_member_cache from public,anon,authenticated;
grant select,insert,update,delete on public.hommio_klaviyo_member_cache to service_role;

create function public.hommio_reset_klaviyo_directory() returns trigger language plpgsql set search_path='' as $$
begin
  if new.oauth_token_ref is distinct from old.oauth_token_ref then
    new.segment_account_id:=null; new.segment_shop_domain:=null; new.segment_synced_at:=null;
    new.segment_next_at:=now(); new.segment_run_id:=null; new.segment_sync_status:='pending'; new.segment_count:=null;
    delete from public.hommio_klaviyo_directory_snapshot where customer_id=old.customer_id;
    delete from public.hommio_klaviyo_member_cache where customer_id=old.customer_id;
    update public.klaviyo_segment set is_active=false where customer_id=old.customer_id and segment_id<>'fc:all';
  end if;
  return new;
end $$;
create trigger hommio_klaviyo_grant_changed before update of oauth_token_ref on public.customer_klaviyo_config
for each row execute function public.hommio_reset_klaviyo_directory();

create function public.hommio_claim_klaviyo_segments(p_customer bigint default null)
returns table(customer_id bigint,shop_domain text,run_id uuid,token_ref text)
language sql set search_path='' as $$
  with due as (
    select k.customer_id,s.shop_domain from public.customer_klaviyo_config k
    join public.customer_shopify_config s on s.customer_id=k.customer_id and s.status='active'
    where k.oauth_token_ref is not null and k.segment_next_at<=now() and (p_customer is null or k.customer_id=p_customer)
    order by k.segment_next_at,k.customer_id limit 1 for update of k skip locked
  )
  update public.customer_klaviyo_config k set segment_run_id=gen_random_uuid(),segment_next_at=now()+interval '5 minutes',segment_sync_status='running'
  from due where due.customer_id=k.customer_id returning k.customer_id,due.shop_domain,k.segment_run_id,k.oauth_token_ref
$$;

create function public.hommio_finish_klaviyo_segments(p_customer bigint,p_run uuid,p_shop text,p_account text,p_rows jsonb,
  p_failure text,p_retry integer)
returns boolean language plpgsql set search_path='' as $$
declare cfg public.customer_klaviyo_config; stamp timestamptz:=clock_timestamp();
begin
  select k.* into cfg from public.customer_klaviyo_config k
  join public.customer_shopify_config s on s.customer_id=k.customer_id and s.status='active' and s.shop_domain=p_shop
  where k.customer_id=p_customer and k.segment_run_id=p_run and k.oauth_token_ref is not null for update of k;
  if not found then return false; end if;
  if p_failure is not null then
    if p_failure not in ('retry','authorization','shop_mismatch') then raise exception 'Invalid sync failure';end if;
    update public.customer_klaviyo_config set segment_sync_status=p_failure,segment_run_id=null,
      segment_next_at=stamp+make_interval(secs=>greatest(60,p_retry)),
      segment_synced_at=case when p_failure='retry' then segment_synced_at end where customer_id=p_customer;
    return true;
  end if;
  if nullif(p_account,'') is null or jsonb_typeof(p_rows) is distinct from 'array' then raise exception 'Invalid Klaviyo directory'; end if;
  if cfg.segment_account_id is not null and cfg.segment_account_id<>p_account then
    update public.customer_klaviyo_config set segment_sync_status='authorization',segment_run_id=null,
      segment_synced_at=null,segment_next_at=stamp+interval '15 minutes' where customer_id=p_customer;
    return false;
  end if;
  insert into public.hommio_klaviyo_directory_snapshot(customer_id,token_ref,account_id,shop_domain,synced_at,entries)
    values(p_customer,cfg.oauth_token_ref,p_account,p_shop,stamp,p_rows)
    on conflict(customer_id) do update set token_ref=excluded.token_ref,account_id=excluded.account_id,
      shop_domain=excluded.shop_domain,synced_at=excluded.synced_at,entries=excluded.entries;
  insert into public.klaviyo_segment(customer_id,segment_id,name,is_active,is_processing,synced_at)
    select p_customer,x.segment_id,x.name,x.is_active,x.is_processing,stamp
    from jsonb_to_recordset(p_rows) as x(segment_id text,name text,is_active boolean,is_processing boolean)
    where x.segment_id<>'fc:all'
    on conflict(customer_id,segment_id) do update set name=excluded.name,is_active=excluded.is_active,
      is_processing=excluded.is_processing,synced_at=excluded.synced_at;
  update public.klaviyo_segment set is_active=false,is_processing=false
  where customer_id=p_customer and segment_id<>'fc:all' and synced_at is distinct from stamp and is_active is distinct from false;
  update public.customer_klaviyo_config set segment_account_id=p_account,segment_shop_domain=p_shop,segment_count=jsonb_array_length(p_rows),
    segment_synced_at=stamp,segment_sync_status='ready',segment_run_id=null,segment_next_at=stamp+interval '15 minutes'
    where customer_id=p_customer;
  return true;
end $$;

create function public.hommio_klaviyo_audience_catalog(p_customer bigint)
returns table(segment_id text,name text,is_active boolean,is_processing boolean,synced_at timestamptz)
language sql stable set search_path='' as $$
  select d.segment_id,d.name,d.is_active,d.is_processing,snap.synced_at
  from public.hommio_klaviyo_directory_snapshot snap
  join public.customer_klaviyo_config k on (k.customer_id,k.oauth_token_ref,k.segment_account_id,k.segment_shop_domain,k.segment_synced_at)=
    (snap.customer_id,snap.token_ref,snap.account_id,snap.shop_domain,snap.synced_at)
  join public.customer_shopify_config shop on shop.customer_id=k.customer_id and shop.shop_domain=snap.shop_domain and shop.status='active'
  cross join lateral jsonb_to_recordset(snap.entries) as d(segment_id text,name text,is_active boolean,is_processing boolean)
  where snap.customer_id=p_customer and d.segment_id<>'fc:all' and d.is_active and not d.is_processing
  order by d.name,d.segment_id
$$;

create function public.hommio_klaviyo_card_identity(p_customer bigint,p_sn text,p_hash text)
returns jsonb language sql stable set search_path='' as $$
  select jsonb_build_object('tokenRef',k.oauth_token_ref,'account',k.segment_account_id,'shop',s.shop_domain,
    'shopper',s.shopify_customer_id,'email',s.email,'profileId',m.profile_id,'started',statement_timestamp(),
    'segments',case when m.fetched_at>now()-interval '5 minutes' then m.segments end,
    'expiresAt',case when m.fetched_at>now()-interval '5 minutes' then floor(extract(epoch from (m.fetched_at+interval '5 minutes'))*1000)::bigint end)
  from public.hommio_device_session s join public.customer_shopify_config shop on
    (shop.customer_id,shop.shop_domain)=(s.customer_id,s.shop_domain) and shop.status='active'
  join public.customer_klaviyo_config k on k.customer_id=s.customer_id and k.segment_shop_domain=s.shop_domain
  left join public.hommio_klaviyo_member_cache m on (m.customer_id,m.shop_domain,m.account_id,m.token_ref,m.shopper)=
    (s.customer_id,s.shop_domain,k.segment_account_id,k.oauth_token_ref,s.shopify_customer_id)
    and m.email_hash=encode(sha256(convert_to(lower(btrim(s.email)),'UTF8')),'hex')
  where s.customer_id=p_customer and s.sn=p_sn and s.token_hash=p_hash and s.expires_at>now() and nullif(btrim(s.email),'') is not null
    and k.segment_account_id is not null and k.oauth_token_ref is not null and k.segment_synced_at > now()-interval '16 minutes'
$$;

create function public.hommio_save_klaviyo_membership(p_customer bigint,p_sn text,p_hash text,p_token text,p_account text,p_shop text,
  p_profile text,p_segments text[],p_started timestamptz)
returns boolean language plpgsql set search_path='' as $$
declare ident jsonb;
begin
  select public.hommio_klaviyo_card_identity(p_customer,p_sn,p_hash) into ident;
  if ident is null or (ident->>'tokenRef',ident->>'account',ident->>'shop') is distinct from (p_token,p_account,p_shop)
     or p_started>clock_timestamp() or p_started<now()-interval '5 minutes' or p_segments is null or nullif(p_profile,'') is null then return false; end if;
  insert into public.hommio_klaviyo_member_cache as cache(customer_id,token_ref,account_id,shop_domain,shopper,email_hash,profile_id,segments,fetched_at)
    values (p_customer,p_token,p_account,p_shop,ident->>'shopper',encode(sha256(convert_to(lower(btrim(ident->>'email')),'UTF8')),'hex'),p_profile,p_segments,p_started)
    on conflict(customer_id,token_ref,account_id,shop_domain,shopper) do update set
    email_hash=excluded.email_hash,profile_id=excluded.profile_id,segments=excluded.segments,fetched_at=excluded.fetched_at
    where cache.fetched_at<=excluded.fetched_at;
  return true;
end $$;

revoke all on function public.hommio_reset_klaviyo_directory(),public.hommio_claim_klaviyo_segments(bigint),
 public.hommio_finish_klaviyo_segments(bigint,uuid,text,text,jsonb,text,integer), public.hommio_klaviyo_audience_catalog(bigint),
 public.hommio_klaviyo_card_identity(bigint,text,text), public.hommio_save_klaviyo_membership(bigint,text,text,text,text,text,text,text[],timestamptz)
 from public,anon,authenticated;
grant execute on function public.hommio_claim_klaviyo_segments(bigint),
 public.hommio_finish_klaviyo_segments(bigint,uuid,text,text,jsonb,text,integer),public.hommio_klaviyo_audience_catalog(bigint),
 public.hommio_klaviyo_card_identity(bigint,text,text),public.hommio_save_klaviyo_membership(bigint,text,text,text,text,text,text,text[],timestamptz)
 to service_role;
