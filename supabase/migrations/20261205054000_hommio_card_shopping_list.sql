-- The registered DTC shopping list is read before recipe and recommendation details.
create or replace function public.hommio_card_shopping_list(p_sn text)
returns jsonb
language sql stable security invoker set search_path='' as $$
  select case when c.channel = 'dtc' then jsonb_build_object(
    'sn', c.sn,
    'brand', coalesce(public.hommio_for_you_presentation(c.customer_id, c.channel)->'appearance'->>'name', c.brand),
    'channel', c.channel,
    'outboundPolicy', 1,
    'detailsDeferred', true,
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', i.id, 'label', i.label, 'purchased', i.purchased, 'revision', i.revision
      ) order by i.created_at, i.id)
      from public.hommio_list_item i
      where (i.customer_id, i.sn) = (c.customer_id, c.sn)
    ), '[]'::jsonb)
  ) else jsonb_build_object('channel', c.channel) end
  from public.hommio_card_context(p_sn) c
$$;

revoke all on function public.hommio_card_shopping_list(text) from public, anon, authenticated;
grant execute on function public.hommio_card_shopping_list(text) to service_role;
notify pgrst, 'reload schema';
