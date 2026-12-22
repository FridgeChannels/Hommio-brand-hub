-- Keep historical audiences until an operator explicitly replaces the rule.
-- Replacing the existing RPC preserves its service-role-only grants.
create or replace function public.hommio_set_coupon_claim_rule(p_customer bigint,p_coupon uuid,p_mode text,
  p_points integer,p_enabled boolean,p_expected jsonb)
returns boolean language plpgsql security invoker set search_path='' as $$
declare
  coupon public.hommio_coupon%rowtype;
  saved public.hommio_coupon_unlock%rowtype;
  next_points integer;
  current_state jsonb;
begin
  if p_mode is null or p_mode not in ('direct','points') or p_enabled is null
     or (p_mode='points' and (p_points is null or p_points<=0))
     or (p_mode<>'points' and p_points is not null)
     or jsonb_typeof(p_expected) is distinct from 'object' then
    raise exception 'Choose a valid claim rule.' using errcode='22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('hommio-points:' || p_customer::text,0));
  if public.hommio_toki_program(p_customer,'dtc') or exists(
    select from public.hommio_integration where customer_id=p_customer and provider='toki' and status='ready'
  ) then raise exception 'Toki manages new rewards.' using errcode='55000'; end if;
  select * into coupon from public.hommio_coupon
    where (id,customer_id,channel,source)=(p_coupon,p_customer,'dtc','shopify')
      and external_id<>'shopify-welcome' for update;
  if not found then raise exception 'Coupon is no longer editable.' using errcode='55000'; end if;
  select * into saved from public.hommio_coupon_unlock
    where (coupon_id,condition_key,audience)=(p_coupon,'points','everyone') for update;
  if found and not saved.writable then raise exception 'This coupon rule is read-only.' using errcode='55000'; end if;
  next_points := case when p_mode='direct' then 0 else p_points end;
  current_state := jsonb_build_object('mode',coupon.claim_mode,'points',saved.points,'enabled',coupon.enabled);
  if current_state = jsonb_build_object('mode',p_mode,'points',next_points,'enabled',p_enabled) then return true; end if;
  if current_state is distinct from p_expected then
    raise exception 'The coupon rule changed. Refresh and try again.' using errcode='55000';
  end if;
  insert into public.hommio_coupon_unlock(coupon_id,condition_key,audience,points,writable)
    values(p_coupon,'points','everyone',next_points,true)
    on conflict (coupon_id,condition_key,audience) do update set points=excluded.points;
  update public.hommio_coupon set claim_mode=p_mode, enabled=p_enabled where id=p_coupon and customer_id=p_customer;
  return true;
end $$;
