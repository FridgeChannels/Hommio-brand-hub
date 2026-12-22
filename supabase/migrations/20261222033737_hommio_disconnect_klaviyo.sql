-- Called after Klaviyo confirms revocation. Compare the grant again under the row lock.
create function public.hommio_disconnect_klaviyo(p_customer bigint, p_access_ref text, p_refresh_ref text)
returns boolean language plpgsql set search_path = '' as $$
declare
  access_ref text := coalesce(p_access_ref, 'KLAVIYO_OAUTH_TOKEN_REF_' || p_customer);
  refresh_ref text := p_refresh_ref;
begin
  if refresh_ref is null and access_ref = 'KLAVIYO_OAUTH_TOKEN_REF_' || p_customer then
    refresh_ref := 'KLAVIYO_OAUTH_REFRESH_REF_' || p_customer;
  end if;
  update public.customer_klaviyo_config
     set oauth_token_ref = null, oauth_refresh_ref = null, token_expires_at = null,
         account_name = null, account_email = null, scopes = null, updated_at = now()
   where customer_id = p_customer
     and oauth_token_ref is not distinct from p_access_ref
     and oauth_refresh_ref is not distinct from p_refresh_ref;
  if not found then return false; end if;
  perform public.fc_vault_delete_secret(access_ref);
  perform public.fc_vault_delete_secret(refresh_ref);
  return true;
end $$;

revoke all on function public.hommio_disconnect_klaviyo(bigint,text,text) from public,anon,authenticated;
grant execute on function public.hommio_disconnect_klaviyo(bigint,text,text) to service_role;
