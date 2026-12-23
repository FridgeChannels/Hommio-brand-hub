-- Compare the reviewed identity under the same locks as first acceptance.
-- Keep the deployed seven-argument writer for idempotency and rolling updates.
create function public.hommio_accept_community_agreement(
  p_customer bigint, p_actor uuid, p_channel text, p_version text,
  p_text text, p_sha256 text, p_accepted boolean, p_brand_name text
) returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.customer where id=p_customer and auth_user_id=p_actor and status=1 for update;
  if not found then raise exception 'Brand access changed'; end if;
  if not exists (select 1 from public.hommio_community_agreement where customer_id=p_customer) then
    perform 1 from public.hommio_brand_setting where customer_id=p_customer for update;
    if public.hommio_brand_display_name(p_customer) is distinct from p_brand_name then
      raise exception 'Brand name changed';
    end if;
  end if;
  return public.hommio_accept_community_agreement(
    p_customer,p_actor,p_channel,p_version,p_text,p_sha256,p_accepted);
end;
$$;
revoke all on function public.hommio_accept_community_agreement(bigint,uuid,text,text,text,text,boolean,text)
  from public, anon, authenticated;
grant execute on function public.hommio_accept_community_agreement(bigint,uuid,text,text,text,text,boolean,text)
  to service_role;
