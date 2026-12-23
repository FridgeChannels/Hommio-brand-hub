-- Existing integrations remain usable, but have not yet passed a setup sign-in.
alter table public.customer_shopify_config
  add column customer_account_type text check (customer_account_type in ('public','confidential')),
  add column customer_account_revision uuid not null default gen_random_uuid(),
  add column customer_account_verified_at timestamptz,
  add column customer_account_verified_callback text,
  add column customer_account_failed_at timestamptz;

create function public.hommio_invalidate_customer_signin() returns trigger
language plpgsql set search_path='' as $$
begin
  if new.shopify_customer_account_client_id is null then
    new.customer_account_type := null;
  elsif new.shopify_customer_account_client_secret_ref is distinct from old.shopify_customer_account_client_secret_ref then
    new.customer_account_type := case when new.shopify_customer_account_client_secret_ref is null then 'public' else 'confidential' end;
  end if;
  if row(new.shop_domain,new.shopify_shop_id,new.status,new.customer_account_type,
         new.shopify_customer_account_client_id,new.shopify_customer_account_client_secret_ref)
     is distinct from
     row(old.shop_domain,old.shopify_shop_id,old.status,old.customer_account_type,
         old.shopify_customer_account_client_id,old.shopify_customer_account_client_secret_ref) then
    new.customer_account_revision := gen_random_uuid();
    new.customer_account_verified_at := null;
    new.customer_account_verified_callback := null;
    new.customer_account_failed_at := null;
  end if;
  return new;
end $$;
create trigger hommio_invalidate_customer_signin before update on public.customer_shopify_config
for each row execute function public.hommio_invalidate_customer_signin();

-- On reconnect the existing hommio_restore_shopify_signin trigger runs first.
-- A restored public client must never pick up a previous default Vault secret.
create function public.hommio_set_customer_signin_type() returns trigger
language plpgsql set search_path='' as $$
begin
  if new.shopify_customer_account_client_id is not null and new.customer_account_type is null then
    new.customer_account_type := case when new.shopify_customer_account_client_secret_ref is null
      then 'public' else 'confidential' end;
  end if;
  return new;
end $$;
create trigger hommio_set_customer_signin_type before insert on public.customer_shopify_config
for each row execute function public.hommio_set_customer_signin_type();

alter table public.hommio_device_oauth
  add column setup_revision uuid,
  add column setup_callback_url text,
  add constraint hommio_setup_oauth_scope check ((setup_revision is null) = (setup_callback_url is null));
notify pgrst,'reload schema';
