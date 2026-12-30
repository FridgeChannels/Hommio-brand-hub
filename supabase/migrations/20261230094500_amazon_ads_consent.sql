-- Pending Login with Amazon grants can be redeemed on any service instance.
create table public.hommio_ads_consent (
  ticket text primary key check (ticket ~ '^[0-9a-f]{64}$'),
  expires_at timestamptz not null default (now()+interval '10 minutes')
);
create index hommio_ads_consent_expiry on public.hommio_ads_consent(expires_at);
alter table public.hommio_ads_consent enable row level security;
revoke all on public.hommio_ads_consent from public,anon,authenticated;
grant select,insert,delete,update on public.hommio_ads_consent to service_role;

create function public.hommio_ads_consent_ticket(p_action text,p_key text default null,p_value text default null)
returns text language plpgsql security invoker set search_path='' as $$
declare
  secret_name text := 'HOMMIO_ADS_PENDING_' || p_key;
  result text;
  expired text;
begin
  if p_action='purge' then
    for expired in delete from public.hommio_ads_consent where expires_at<=now() returning ticket loop
      perform public.fc_vault_delete_secret('HOMMIO_ADS_PENDING_'||expired);
    end loop;
    return null;
  end if;
  if p_action='save' then
    insert into public.hommio_ads_consent(ticket) values(p_key);
    perform public.fc_vault_store_secret(secret_name,p_value);
    return null;
  end if;
  if p_action not in ('read','take') then raise exception 'Unknown grant action'; end if;
  perform 1 from public.hommio_ads_consent where ticket=p_key and expires_at>now() for update;
  if not found then return null; end if;
  result:=public.fc_vault_resolve_secret(secret_name);
  if p_action='take' then
    delete from public.hommio_ads_consent where ticket=p_key;
    perform public.fc_vault_delete_secret(secret_name);
  end if;
  return result;
end $$;
revoke all on function public.hommio_ads_consent_ticket(text,text,text) from public,anon,authenticated;
grant execute on function public.hommio_ads_consent_ticket(text,text,text) to service_role;
