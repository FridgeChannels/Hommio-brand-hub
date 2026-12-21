-- Keep historical rows intact while restricting new credentials immediately.
alter table public.hommio_integration
  drop constraint if exists hommio_integration_provider_check,
  add constraint hommio_integration_provider_check check (provider = 'toki') not valid;

do $$
begin
  if not exists (select 1 from public.hommio_integration where provider <> 'toki') then
    alter table public.hommio_integration validate constraint hommio_integration_provider_check;
  end if;
end $$;
