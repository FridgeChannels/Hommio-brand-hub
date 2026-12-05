alter table public.hommio_toki_oauth add column last_result text
  check (last_result in ('denied','invalid_code','invalid_state','shop_mismatch','token_rejected','membership_unavailable','connection_changed'));

-- Start a fresh attempt on the same row and clear the previous outcome in that transaction.
create or replace function public.hommio_toki_begin_pkce_auth(p_customer bigint,p_shop text,p_hash text,p_client text,p_secret text,p_url text,p_verifier text)
returns void language plpgsql set search_path='' as $$
begin
  if p_verifier is null or p_verifier !~ '^[A-Za-z0-9_-]{43}$' then
    raise exception 'Invalid Toki code verifier' using errcode='22023';
  end if;
  perform public.hommio_toki_begin_auth(p_customer,p_shop,p_hash,p_client,p_secret,p_url);
  update public.hommio_toki_oauth set last_result=null where customer_id=p_customer;
  perform public.fc_vault_store_secret('HOMMIO_TOKI_PENDING_'||p_customer,
    jsonb_build_object('clientId',p_client,'clientSecret',p_secret,'codeVerifier',p_verifier)::text);
end $$;
