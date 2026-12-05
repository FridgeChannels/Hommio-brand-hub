-- Store the per-attempt verifier with the existing pending authorization; taking the ticket wipes this entry.
create function public.hommio_toki_begin_pkce_auth(p_customer bigint,p_shop text,p_hash text,p_client text,p_secret text,p_url text,p_verifier text)
returns void language plpgsql set search_path='' as $$
begin
  if p_verifier is null or p_verifier !~ '^[A-Za-z0-9_-]{43}$' then
    raise exception 'Invalid Toki code verifier' using errcode='22023';
  end if;
  perform public.hommio_toki_begin_auth(p_customer,p_shop,p_hash,p_client,p_secret,p_url);
  perform public.fc_vault_store_secret('HOMMIO_TOKI_PENDING_'||p_customer,
    jsonb_build_object('clientId',p_client,'clientSecret',p_secret,'codeVerifier',p_verifier)::text);
end $$;
revoke all on function public.hommio_toki_begin_pkce_auth(bigint,text,text,text,text,text,text) from public,anon,authenticated;
grant execute on function public.hommio_toki_begin_pkce_auth(bigint,text,text,text,text,text,text) to service_role;
