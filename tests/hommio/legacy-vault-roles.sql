-- Validate the shared installation's older Vault interface using only role metadata.
do $$
declare
  routine regprocedure := to_regprocedure('public.get_vault_secret(text)');
begin
  if routine is null then return; end if;
  if has_function_privilege('anon',routine,'execute') or has_function_privilege('authenticated',routine,'execute') then
    raise exception 'Old Vault interface permits client access';
  end if;
  if not has_function_privilege('service_role',routine,'execute') then
    raise exception 'Server Vault access must be retained';
  end if;
end; $$;
