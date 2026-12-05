-- Supabase may have provisioned explicit function grants on individual client roles.
-- The Vault RPCs are called exclusively by authenticated server-side services.
do $$
declare helper regprocedure;
begin
  for helper in select p.oid::regprocedure from pg_catalog.pg_proc p
    where p.pronamespace='public'::regnamespace and p.proname in
      ('fc_vault_store_secret','fc_vault_resolve_secret','fc_vault_has_secret','fc_vault_delete_secret')
  loop
    execute format('revoke all on function %s from public, anon, authenticated', helper);
    execute format('grant execute on function %s to service_role', helper);
  end loop;
end $$;
