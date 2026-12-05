-- Permission metadata only; never fetch a credential.
do $$
declare fn regprocedure; role_name text;
begin
  foreach role_name in array array['anon','authenticated'] loop
    for fn in select oid::regprocedure from pg_catalog.pg_proc
      where pronamespace='public'::regnamespace and proname in ('fc_vault_resolve_secret','fc_vault_has_secret','fc_vault_delete_secret','fc_vault_store_secret') loop
      if has_function_privilege(role_name,fn,'execute') or not has_function_privilege('service_role',fn,'execute') then
        raise exception 'Vault role boundary is incomplete'; end if;
    end loop;
  end loop;
end $$;
