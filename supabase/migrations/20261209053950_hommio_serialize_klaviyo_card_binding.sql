-- Serialize capture and explicit disconnect per card. Two browsers disconnecting
-- in parallel must not each leave the binding because the other session still exists.
create or replace function public.hommio_capture_klaviyo_card_binding(p_customer bigint, p_sn text, p_hash text)
returns boolean language plpgsql volatile set search_path = '' as $$
declare session public.hommio_device_session;
begin
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(concat_ws(':','hommio_klaviyo_card_binding',p_customer,p_sn),0)
  );
  select s.* into session from public.hommio_device_session s
  join public.customer_shopify_config shop on (shop.customer_id, shop.shop_domain) = (s.customer_id, s.shop_domain)
    and shop.status = 'active'
  join public.customer_klaviyo_config k on k.customer_id = s.customer_id and k.segment_shop_domain = s.shop_domain
    and k.oauth_token_ref is not null and k.segment_account_id is not null
  where (s.customer_id, s.sn, s.token_hash) = (p_customer, p_sn, p_hash)
    and s.expires_at > now() and nullif(btrim(s.email), '') is not null
  for key share of s;
  if not found then return false; end if;

  insert into public.hommio_klaviyo_card_binding as binding (
    customer_id, sn, shop_domain, shopper_hash, email_hash, session_expires_at
  ) values (p_customer, p_sn, session.shop_domain,
    encode(sha256(convert_to(session.shopify_customer_id, 'UTF8')), 'hex'),
    encode(sha256(convert_to(lower(btrim(session.email)), 'UTF8')), 'hex'), session.expires_at)
  on conflict (customer_id, sn) do update set
    shop_domain = excluded.shop_domain, shopper_hash = excluded.shopper_hash,
    email_hash = excluded.email_hash, session_expires_at = excluded.session_expires_at
  where binding.session_expires_at <= excluded.session_expires_at;
  return found;
end
$$;

-- This is an explicit browser disconnect. Expiry cleanup and OAuth rotation use their
-- existing paths, so neither implicitly revokes the estimate's standing binding.
create or replace function public.hommio_disconnect_card_session(p_customer bigint, p_sn text, p_hash text)
returns void language plpgsql volatile set search_path = '' as $$
declare session public.hommio_device_session;
begin
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(concat_ws(':','hommio_klaviyo_card_binding',p_customer,p_sn),0)
  );
  delete from public.hommio_device_session s
  where (s.customer_id, s.sn, s.token_hash) = (p_customer, p_sn, p_hash)
  returning s.* into session;
  if not found then return; end if;

  delete from public.hommio_klaviyo_card_binding b
  where (b.customer_id, b.sn, b.shop_domain, b.shopper_hash) = (p_customer, p_sn, session.shop_domain,
    encode(sha256(convert_to(session.shopify_customer_id, 'UTF8')), 'hex'))
    and not exists (
      select from public.hommio_device_session s
      where (s.customer_id, s.sn, s.shop_domain, s.shopify_customer_id)
        = (p_customer, p_sn, session.shop_domain, session.shopify_customer_id)
        and s.expires_at > now()
    );
end
$$;
