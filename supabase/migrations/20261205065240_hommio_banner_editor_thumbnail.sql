alter table public.hommio_campaign_banner_asset add column editor_thumbnail text
  check (editor_thumbnail is null or (length(editor_thumbnail)<=65536 and editor_thumbnail like 'data:image/webp;base64,%'));

-- Only the opened campaign needs image bytes. Keep list and card reads lightweight.
create function public.hommio_campaign_editor_rows(p_customer bigint,p_channel text,p_id uuid)
returns jsonb language sql stable strict set search_path='' as $$
  select coalesce(jsonb_agg(r.value || jsonb_build_object('bannerThumbnails', coalesce((
    select jsonb_object_agg(a.image_url,a.editor_thumbnail)
    from public.hommio_campaign_banner_asset a
    where a.customer_id=p_customer and a.channel=p_channel and a.editor_thumbnail is not null
      and (a.image_url=r.value#>>'{draft,banner,imageUrl}' or exists (
        select 1 from jsonb_array_elements(r.value->'blocks') b
        where b->>'block_type' in ('banner','hero') and a.image_url=b#>>'{payload,imageUrl}'
      ))
  ),'{}'::jsonb))),'[]'::jsonb)
  from jsonb_array_elements(public.hommio_campaign_v11_rows(p_customer,p_channel,p_id)) r
$$;
revoke all on function public.hommio_campaign_editor_rows(bigint,text,uuid) from public,anon,authenticated;
grant execute on function public.hommio_campaign_editor_rows(bigint,text,uuid) to service_role;
