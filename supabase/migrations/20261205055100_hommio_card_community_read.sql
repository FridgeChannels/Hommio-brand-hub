-- Keep registered card, feed visibility, and attribution in a single database read.
create or replace function public.hommio_card_community_read(p_sn text)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object('card', to_jsonb(c)) || case when c.channel = 'dtc' then
    jsonb_build_object(
      'feed', public.hommio_card_community(c.sn),
      'presentation', public.hommio_for_you_presentation(c.customer_id, c.channel)
    ) else '{}'::jsonb end
  from public.hommio_card_program_context(p_sn) c;
$$;

revoke all on function public.hommio_card_community_read(text) from public, anon, authenticated;
grant execute on function public.hommio_card_community_read(text) to service_role;
notify pgrst, 'reload schema';
