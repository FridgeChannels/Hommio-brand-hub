-- Both worker generations use one store lease. No heartbeat means the original claim path remains available.
create table hi.catalog_worker(singleton boolean primary key check(singleton),last_seen timestamptz not null);
alter table hi.catalog_worker enable row level security;
revoke all on hi.catalog_worker from public,anon,authenticated,service_role;

create function hi.claim_catalog_job(profile_capable boolean)
returns table (customer_id bigint, shop_domain text, run_id uuid, connection_updated_at timestamptz)
language plpgsql security definer set search_path = '' as $$
declare
  checked_at timestamptz := clock_timestamp();
  today date := (checked_at at time zone 'America/New_York')::date;
  candidate record;
  lease_id uuid := gen_random_uuid();
begin
  if profile_capable then
    insert into hi.catalog_worker as w (singleton,last_seen) values(true,checked_at)
      on conflict(singleton) do update set last_seen=excluded.last_seen
        where w.last_seen<excluded.last_seen-interval '30 seconds';
  end if;
  select cfg.customer_id, lower(cfg.shop_domain) as shop_domain, cfg.updated_at into candidate
  from public.customer_shopify_config cfg
  left join public.hommio_shopify_catalog_sync sync
    on sync.customer_id = cfg.customer_id and sync.shop_domain = lower(cfg.shop_domain)
  where cfg.status = 'active'
    and cfg.shop_domain ~* '^[a-z0-9][a-z0-9-]*[.]myshopify[.]com$'
    and cfg.access_token_ref <> ''
    and (profile_capable or
      not exists(select from hi.catalog_worker where last_seen>checked_at-interval '12 minutes') or
      not exists(select from hi.scope s where s.customer_id=cfg.customer_id and s.channel='dtc'
        and s.provider='shopify' and s.scope_kind='store' and s.store_ref=lower(cfg.shop_domain) and s.state='active'))
    and sync.synced_on is distinct from today
    and (sync.lease_until is null or sync.lease_until <= checked_at)
  order by sync.finished_at nulls first, cfg.customer_id
  limit 1 for update of cfg skip locked;
  if not found then return; end if;

  insert into public.hommio_shopify_catalog_sync as sync (customer_id, shop_domain, run_id, lease_until)
    values (candidate.customer_id, candidate.shop_domain, lease_id, checked_at + interval '1 hour')
  on conflict on constraint hommio_shopify_catalog_sync_pkey do update
    set run_id = excluded.run_id, lease_until = excluded.lease_until
    where sync.synced_on is distinct from today
      and (sync.lease_until is null or sync.lease_until <= checked_at);
  if found then
    return query select candidate.customer_id, candidate.shop_domain, lease_id, candidate.updated_at;
  end if;
end;
$$;

revoke all on function hi.claim_catalog_job(boolean) from public,anon,authenticated,service_role;

create or replace function public.hommio_claim_shopify_catalog_sync()
returns table(customer_id bigint,shop_domain text,run_id uuid,connection_updated_at timestamptz)
language sql security definer set search_path='' as $$
 select * from hi.claim_catalog_job(false)
$$;
revoke all on function public.hommio_claim_shopify_catalog_sync() from public,anon,authenticated;
grant execute on function public.hommio_claim_shopify_catalog_sync() to service_role;

create or replace function public.hommio_claim_profile_catalog_sync()
returns table(customer_id bigint,shop_domain text,run_id uuid,connection_updated_at timestamptz)
language sql security definer set search_path='' as $$
 select * from hi.claim_catalog_job(true)
$$;
revoke all on function public.hommio_claim_profile_catalog_sync() from public,anon,authenticated;
grant execute on function public.hommio_claim_profile_catalog_sync() to service_role;
