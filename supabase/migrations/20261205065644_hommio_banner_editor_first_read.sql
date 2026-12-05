-- Called after the server verifies the session subject, only on a direct campaign visit.
create function public.hommio_banner_editor_first_read(p_auth_user uuid,p_channel text,p_id uuid)
returns jsonb language sql stable strict set search_path='' as $$
  select jsonb_build_object('customer',jsonb_build_object(
    'id',c.id,'auth_user_id',c.auth_user_id,'nickname',c.nickname,'email',c.email,
    'avatar_url',c.avatar_url,'status',c.status,'product_line',c.product_line),
    'campaigns',public.hommio_campaign_editor_rows(c.id,p_channel,p_id))
  from public.customer c where c.auth_user_id=p_auth_user
$$;
revoke all on function public.hommio_banner_editor_first_read(uuid,text,uuid) from public,anon,authenticated;
grant execute on function public.hommio_banner_editor_first_read(uuid,text,uuid) to service_role;
