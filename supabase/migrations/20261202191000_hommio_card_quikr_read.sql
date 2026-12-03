-- Resolve both the physical card and its channel-specific shortcut overrides in one read.
create function public.hommio_card_quikr_links(p_sn text)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select coalesce((
    select jsonb_agg(jsonb_build_object('shortcut', l.shortcut, 'title', l.title, 'url', l.url))
    from public.hommio_quikr_link l
    where (l.customer_id,l.channel)=(c.customer_id,c.channel) and l.shortcut is not null
  ), '[]'::jsonb)
  from public.hommio_card_context(p_sn) c
$$;
revoke all on function public.hommio_card_quikr_links(text) from public, anon, authenticated;
grant execute on function public.hommio_card_quikr_links(text) to service_role;
notify pgrst, 'reload schema';
