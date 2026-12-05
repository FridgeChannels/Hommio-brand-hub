-- Preserve server access to the older shared installation's Vault function.
do $$
begin
  if to_regprocedure('public.get_vault_secret(text)') is not null then
    revoke all on function public.get_vault_secret(text) from public, anon, authenticated;
    grant execute on function public.get_vault_secret(text) to service_role;
  end if;
end; $$;
