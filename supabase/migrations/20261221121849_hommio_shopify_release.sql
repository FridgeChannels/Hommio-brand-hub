-- Preserve only the merchant's separate Customer Account API settings.
-- Neither store ownership nor an Admin API grant is kept here.
create table public.hommio_shopify_signin_settings (
  customer_id bigint not null references public.customer(id) on delete cascade,
  shop_id text not null,
  shop_domain text not null,
  client_id text,
  secret_ref text,
  primary key(customer_id,shop_id,shop_domain)
);
alter table public.hommio_shopify_signin_settings enable row level security;
revoke all on public.hommio_shopify_signin_settings from public,anon,authenticated;
grant select,insert,update,delete on public.hommio_shopify_signin_settings to service_role;

create function public.hommio_disconnect_shopify(
  p_customer bigint,p_shop text,p_ref text,p_updated_at timestamptz
) returns boolean language plpgsql set search_path = '' as $$
declare
  prior public.customer_shopify_config;
begin
  delete from public.customer_shopify_config
  where customer_id=p_customer and shop_domain=p_shop and status='active'
    and access_token_ref=p_ref and updated_at=p_updated_at
  returning * into prior;
  if not found then return false; end if;
  if exists(select 1 from public.customer_shopify_config where access_token_ref=p_ref) then
    raise exception 'Shopify authorization is shared. Contact support.';
  end if;
  if nullif(prior.shopify_shop_id,'') is not null then
    insert into public.hommio_shopify_signin_settings(customer_id,shop_id,shop_domain,client_id,secret_ref)
    values(p_customer,prior.shopify_shop_id,p_shop,prior.shopify_customer_account_client_id,
           prior.shopify_customer_account_client_secret_ref)
    on conflict(customer_id,shop_id,shop_domain) do update
      set client_id=excluded.client_id, secret_ref=excluded.secret_ref;
  end if;
  perform public.fc_vault_delete_secret(p_ref);
  return true;
end $$;
revoke all on function public.hommio_disconnect_shopify(bigint,text,text,timestamptz) from public,anon,authenticated;
grant execute on function public.hommio_disconnect_shopify(bigint,text,text,timestamptz) to service_role;

create function public.hommio_restore_shopify_signin() returns trigger
language plpgsql set search_path = '' as $$
declare
  prior public.hommio_shopify_signin_settings;
begin
  if new.status='active' and new.shopify_shop_id is not null
     and new.shopify_customer_account_client_id is null
     and new.shopify_customer_account_client_secret_ref is null then
    select * into prior from public.hommio_shopify_signin_settings
      where customer_id=new.customer_id and shop_domain=new.shop_domain and shop_id=new.shopify_shop_id;
    if found then
      new.shopify_customer_account_client_id:=prior.client_id;
      new.shopify_customer_account_client_secret_ref:=prior.secret_ref;
    end if;
  end if;
  return new;
end $$;
revoke all on function public.hommio_restore_shopify_signin() from public,anon,authenticated;
create trigger hommio_restore_shopify_signin before insert on public.customer_shopify_config
for each row execute function public.hommio_restore_shopify_signin();
