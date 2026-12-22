-- Brand-level activation. Leave previously enabled brands and all source rules untouched.
create table public.hommio_community_agreement (
  id uuid primary key default gen_random_uuid(),
  customer_id bigint not null unique references public.customer(id),
  brand_name text not null,
  auth_user_id uuid not null,
  channel text not null check (channel in ('dtc','amazon')),
  accepted_at timestamptz not null default clock_timestamp(),
  version text not null check (length(version) between 1 and 64),
  agreement_text text not null check (length(agreement_text) > 0),
  sha256 text not null check (sha256 = encode(sha256(convert_to(agreement_text,'UTF8')),'hex')),
  accepted boolean not null check (accepted is true)
);
alter table public.hommio_community_agreement enable row level security;
revoke all on public.hommio_community_agreement from public, anon, authenticated, service_role;
grant select on public.hommio_community_agreement to service_role;

create function public.hommio_accept_community_agreement(
  p_customer bigint, p_actor uuid, p_channel text, p_version text,
  p_text text, p_sha256 text, p_accepted boolean
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  brand text;
  receipt public.hommio_community_agreement%rowtype;
  active_channels integer;
begin
  select coalesce(nullif(btrim(nickname),''), 'Brand #' || id::text)
    into brand from public.customer
    where id = p_customer and auth_user_id = p_actor and status = 1 for update;
  if not found or p_accepted is not true then
    raise exception 'Brand access changed';
  end if;

  perform 1 from public.hommio_community_setting where customer_id = p_customer
    order by channel for update;
  select count(*) into active_channels from public.hommio_community_setting
    where customer_id = p_customer and enabled;
  select * into receipt from public.hommio_community_agreement where customer_id = p_customer;
  if found then
    if active_channels <> 2 or receipt.sha256 is distinct from p_sha256
       or receipt.version is distinct from p_version or receipt.auth_user_id is distinct from p_actor then
      raise exception 'Existing activation changed';
    end if;
    return to_jsonb(receipt);
  end if;
  if active_channels > 0 then
    raise exception 'Existing activation has no electronic receipt';
  end if;

  insert into public.hommio_community_agreement
    (customer_id, brand_name, auth_user_id, channel, version, agreement_text, sha256, accepted)
    values (p_customer,brand,p_actor,p_channel,p_version,p_text,p_sha256,p_accepted)
    returning * into receipt;
  insert into public.hommio_community_setting (customer_id,channel,enabled)
    values (p_customer,'dtc',true),(p_customer,'amazon',true)
    on conflict (customer_id,channel) do update set enabled = true;
  return to_jsonb(receipt);
end;
$$;
revoke all on function public.hommio_accept_community_agreement(bigint,uuid,text,text,text,text,boolean)
  from public, anon, authenticated;
grant execute on function public.hommio_accept_community_agreement(bigint,uuid,text,text,text,text,boolean)
  to service_role;
