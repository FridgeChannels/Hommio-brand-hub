-- Run with the repo root as cwd. Restore existing Vault API in the local Supabase only.
\set ON_ERROR_STOP on
begin;
\i supabase/migrations/20260610120000_fc_vault_secret_functions.sql
revoke all on function public.fc_vault_store_secret(text,text),public.fc_vault_resolve_secret(text),public.fc_vault_has_secret(text) from anon,authenticated;
notify pgrst,'reload schema';
commit;
