-- Preserve the registered DTC check and the existing survey eligibility in one request.
create or replace function public.hommio_card_earn_page(p_sn text)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('surveys', public.hommio_earn_surveys(p_sn))
  from public.hommio_card_context(p_sn)
  where channel = 'dtc'
$$;

revoke all on function public.hommio_card_earn_page(text) from public, anon, authenticated;
grant execute on function public.hommio_card_earn_page(text) to service_role;
