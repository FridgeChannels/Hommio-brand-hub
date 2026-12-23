-- A platform suspension must not become a self-service reactivation.
alter table public.hommio_community_setting
  add column brand_disabled boolean not null default false;

create function public.hommio_switch_community(
  p_customer bigint, p_actor uuid, p_enabled boolean, p_sha256 text
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  active_count integer;
  paused_count integer;
  signed_digest text;
begin
  -- Same lock order as hommio_accept_community_agreement.
  perform 1 from public.customer
    where id = p_customer and auth_user_id = p_actor and status = 1 for update;
  if not found or p_enabled is null then
    raise exception 'Brand access changed';
  end if;
  perform 1 from public.hommio_community_setting where customer_id = p_customer
    order by channel for update;
  select count(*) filter (where enabled), count(*) filter (where not enabled and brand_disabled)
    into active_count, paused_count from public.hommio_community_setting where customer_id = p_customer;
  select sha256 into signed_digest from public.hommio_community_agreement where customer_id = p_customer;
  if p_enabled then
    if signed_digest is null or signed_digest is distinct from p_sha256 or paused_count <> 2 then
      raise exception 'Cannot resume Community';
    end if;
    update public.hommio_community_setting set enabled = true, brand_disabled = false
      where customer_id = p_customer;
  elsif active_count > 0 then
    update public.hommio_community_setting
      set enabled = false, brand_disabled = (active_count = 2 and signed_digest is not null)
      where customer_id = p_customer;
  end if;
  return jsonb_build_object('enabled',p_enabled);
end;
$$;
revoke all on function public.hommio_switch_community(bigint,uuid,boolean,text)
  from public,anon,authenticated;
grant execute on function public.hommio_switch_community(bigint,uuid,boolean,text) to service_role;
notify pgrst, 'reload schema';
