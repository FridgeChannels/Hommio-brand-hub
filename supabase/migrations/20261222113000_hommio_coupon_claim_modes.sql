-- A null claim mode preserves every pre-existing coupon's eligibility, including campaign overrides.
alter table public.hommio_coupon add column claim_mode text
  check (claim_mode is null or (channel='dtc' and source='shopify' and claim_mode in ('direct','points','campaign')));

-- Save publish state and the all-household threshold together. The expected state prevents stale writes.
create function public.hommio_set_coupon_claim_rule(p_customer bigint,p_coupon uuid,p_mode text,
  p_points integer,p_enabled boolean,p_expected jsonb)
returns boolean language plpgsql security invoker set search_path='' as $$
declare
  coupon public.hommio_coupon%rowtype;
  saved public.hommio_coupon_unlock%rowtype;
  next_points integer;
  current_state jsonb;
begin
  if p_mode is null or p_mode not in ('direct','points','campaign') or p_enabled is null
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
  next_points := case when p_mode='direct' then 0 when p_mode='points' then p_points end;
  current_state := jsonb_build_object('mode',coupon.claim_mode,'points',saved.points,'enabled',coupon.enabled);
  if current_state = jsonb_build_object('mode',p_mode,'points',next_points,'enabled',p_enabled) then return true; end if;
  if current_state is distinct from p_expected then
    raise exception 'The coupon rule changed. Refresh and try again.' using errcode='55000';
  end if;
  if p_mode='campaign' then
    delete from public.hommio_coupon_unlock where (coupon_id,condition_key,audience)=(p_coupon,'points','everyone');
  else
    insert into public.hommio_coupon_unlock(coupon_id,condition_key,audience,points,writable)
      values(p_coupon,'points','everyone',next_points,true)
      on conflict (coupon_id,condition_key,audience) do update set points=excluded.points;
  end if;
  update public.hommio_coupon set claim_mode=p_mode, enabled=p_enabled where id=p_coupon and customer_id=p_customer;
  return true;
end $$;
revoke all on function public.hommio_set_coupon_claim_rule(bigint,uuid,text,integer,boolean,jsonb) from public,anon,authenticated;
grant execute on function public.hommio_set_coupon_claim_rule(bigint,uuid,text,integer,boolean,jsonb) to service_role;

create or replace function public.hommio_import_shopify_coupons(p_customer_id bigint, p_coupons jsonb)
returns integer
language plpgsql security invoker set search_path = ''
as $$
declare
  imported integer;
  matched jsonb;
begin
  with inserted as (
  insert into public.hommio_coupon (customer_id,channel,source,external_id,title,campaign_id,starts_at,ends_at,status,enabled,claim_mode)
  select p_customer_id,'dtc','shopify',d.external_id,d.title,d.campaign_id,d.starts_at,d.ends_at,d.status,coalesce(d.publish,false),
    case when d.publish is not null then 'direct' end
    from jsonb_to_recordset(p_coupons) d(external_id text,title text,campaign_id uuid,starts_at timestamptz,ends_at timestamptz,status text,publish boolean)
    join public.fc_coupon_campaign f on f.campaign_id=d.campaign_id and f.customer_id=p_customer_id
      and f.shopify_discount_node_id=d.external_id
    on conflict (customer_id,source,external_id) do nothing returning id,claim_mode
  ), rules as (
    insert into public.hommio_coupon_unlock(coupon_id,condition_key,audience,points,writable)
    select id,'points','everyone',0,true from inserted where claim_mode='direct' returning coupon_id
  )
  select count(*) into imported from inserted;

  select jsonb_agg(d || jsonb_build_object('coupon_id',c.id,'display',d->'shopify_display'))
    into matched from jsonb_array_elements(p_coupons) d
    join public.hommio_coupon c on c.customer_id=p_customer_id and c.channel='dtc'
      and c.source='shopify' and c.external_id=d->>'external_id' and c.campaign_id=(d->>'campaign_id')::uuid
    join public.fc_coupon_campaign f on f.customer_id=c.customer_id and f.campaign_id=c.campaign_id
      and f.shopify_discount_node_id=c.external_id;
  perform public.hommio_refresh_shopify_coupons(p_customer_id,matched);
  return imported;
end;
$$;

create or replace function public.hommio_card_coupon_offers(p_customer bigint, p_sn text)
returns table(id uuid, title text, threshold integer, expires_at timestamptz, available boolean)
language sql stable set search_path = pg_catalog, public, pg_temp as $$
  select c.id, c.title, case when c.claim_mode='points' then rule.points
      when c.claim_mode in ('direct','campaign') or audience.offered then 0 else rule.points end, least(c.ends_at, campaign.ends_at),
    (public.fc_campaign_unavailability(p_customer, campaign.campaign_id, card.magnet_id) is null
      and (c.claim_limit is null or c.claim_limit > (
        select count(*) from public.fc_coupon_assignment a
        where a.customer_id=p_customer and a.campaign_id=campaign.campaign_id
          and a.assignment_reason='hommio_points_unlock'))
      and exists(select 1 from public.fc_coupon_code code where code.customer_id=p_customer
        and code.campaign_id=campaign.campaign_id and (code.expires_at is null or code.expires_at > now())
        and case when campaign.distribution_mode='shared_code'
          then code.usage_mode='shared' and code.status in ('available','assigned')
          else code.usage_mode='unique' and code.status='available' end))
  from public.hommio_card_context(p_sn) ctx
  join public.hommio_card card on card.customer_id=ctx.customer_id and card.sn=ctx.sn
  join public.hommio_coupon c on c.customer_id=card.customer_id and c.channel=ctx.channel
  left join public.hommio_coupon_unlock rule on rule.coupon_id=c.id and rule.condition_key='points' and rule.audience='everyone'
  join public.fc_coupon_campaign campaign on campaign.customer_id=c.customer_id and campaign.campaign_id=c.campaign_id
  cross join lateral (select exists (
    select from public.hommio_sn_memberships(ctx.customer_id,ctx.channel,ctx.sn) m
     where m.experience->>'couponId'=c.id::text
  ) as offered) audience
  where (case c.claim_mode
      when 'direct' then true
      when 'points' then rule.points > 0
      when 'campaign' then audience.offered
      else audience.offered or rule.coupon_id is not null end)
    and card.customer_id=p_customer and card.magnet_id is not null and ctx.channel='dtc'
    and c.source='shopify' and c.enabled and (c.status is null or lower(c.status)='active')
    and (c.starts_at is null or c.starts_at<=now()) and (c.ends_at is null or c.ends_at>now())
    and campaign.status='active' and (campaign.starts_at is null or campaign.starts_at<=now())
    and (campaign.ends_at is null or campaign.ends_at>now())
    and not exists(select 1 from public.hommio_integration i where i.customer_id=p_customer and i.provider='toki' and i.status='ready')
    and not exists(select 1 from public.fc_coupon_campaign_segments s where s.customer_id=p_customer and s.campaign_id=campaign.campaign_id and s.status='active')
    and not exists(select 1 from public.fc_coupon_assignment a where a.customer_id=p_customer
      and a.campaign_id=campaign.campaign_id and a.magnet_id=card.magnet_id)
  order by 3, c.title, c.id
$$;


-- A first threshold releases an imported coupon for redemption without changing its terms or stock.
create or replace function public.hommio_publish_point_thresholds(p_customer bigint,p_changes jsonb)
returns integer language plpgsql set search_path = '' as $$
declare
  change record;
  coupon_enabled boolean;
  coupon_mode text;
  saved public.hommio_coupon_unlock%rowtype;
  affected integer := 0;
begin
  if jsonb_typeof(p_changes) is distinct from 'array' then
    raise exception 'Choose at least one coupon threshold.' using errcode='22023';
  end if;
  if jsonb_array_length(p_changes) not between 1 and 100
    or exists (
      select from jsonb_array_elements(p_changes) x(value)
      where coalesce(jsonb_typeof(value->'expected'),'missing') not in ('number','null')
    )
    or exists (
      select from jsonb_to_recordset(p_changes) x(id uuid,expected integer,points integer)
      where x.id is null or x.points is null or x.expected<0 or x.points<0
    )
    or exists (select from jsonb_to_recordset(p_changes) x(id uuid) group by x.id having count(*)>1)
  then raise exception 'Check the coupon thresholds and try again.' using errcode='22023'; end if;

  perform pg_advisory_xact_lock(hashtextextended('hommio-points:' || p_customer::text,0));
  if public.hommio_toki_program(p_customer,'dtc') or exists(
    select from public.hommio_integration where customer_id=p_customer and provider='toki' and status='ready'
  ) then
    raise exception 'Points are managed by the connected loyalty provider.' using errcode='55000';
  end if;

  for change in select * from jsonb_to_recordset(p_changes) x(id uuid,expected integer,points integer) order by id loop
    select c.enabled,c.claim_mode into coupon_enabled,coupon_mode from public.hommio_coupon c
    where (c.id,c.customer_id,c.channel,c.source)=(change.id,p_customer,'dtc','shopify')
      and c.external_id<>'shopify-welcome'
    for update;
    if not found or (coupon_mode is not null and (coupon_mode <> 'points' or change.points <= 0)) then
      raise exception 'A coupon is no longer editable. Refresh and try again.' using errcode='55000';
    end if;

    select * into saved from public.hommio_coupon_unlock
    where (coupon_id,condition_key,audience)=(change.id,'points','everyone') for update;
    if found then
      if coupon_enabled is distinct from true or not saved.writable
        or (saved.points is distinct from change.expected and saved.points<>change.points) then
        raise exception 'A coupon threshold changed or is no longer editable. Refresh and try again.' using errcode='55000';
      end if;
      if saved.points<>change.points then
        update public.hommio_coupon_unlock set points=change.points
        where (coupon_id,condition_key,audience)=(change.id,'points','everyone');
      end if;
    elsif change.expected is null then
      insert into public.hommio_coupon_unlock(coupon_id,condition_key,audience,points,writable)
      values(change.id,'points','everyone',change.points,true);
      if coupon_enabled is distinct from true then
        update public.hommio_coupon set enabled=true where id=change.id and customer_id=p_customer;
      end if;
    else
      raise exception 'A coupon threshold changed or is no longer editable. Refresh and try again.' using errcode='55000';
    end if;
    affected := affected+1;
  end loop;
  return affected;
end;
$$;
revoke all on function public.hommio_publish_point_thresholds(bigint,jsonb) from public,anon,authenticated;
grant execute on function public.hommio_publish_point_thresholds(bigint,jsonb) to service_role;

create or replace function public.hommio_claim_card_coupon(p_customer bigint, p_sn text, p_coupon uuid)
returns text language plpgsql set search_path = pg_catalog, public, pg_temp as $$
declare
  magnet_key bigint;
  reward public.hommio_coupon;
  campaign public.fc_coupon_campaign;
  ticket public.fc_coupon_code;
  offer record;
  total bigint;
begin
  select card.magnet_id into magnet_key from public.hommio_card_context(p_sn) ctx
    join public.hommio_card card on card.customer_id=ctx.customer_id and card.sn=ctx.sn
    where ctx.customer_id=p_customer and ctx.channel='dtc';
  if magnet_key is null then return 'missing'; end if;

  select * into reward from public.hommio_coupon
    where id=p_coupon and customer_id=p_customer and channel='dtc' and source='shopify' for update;
  if not found or reward.campaign_id is null then return 'missing'; end if;
  -- A campaign can back two catalog rows. Serialize the shared pool across both.
  select * into campaign from public.fc_coupon_campaign where campaign_id=reward.campaign_id and customer_id=p_customer for update;
  if not found then return 'missing'; end if;
  if exists(select 1 from public.fc_coupon_assignment a where a.customer_id=p_customer
    and a.campaign_id=reward.campaign_id and a.magnet_id=magnet_key) then return 'claimed'; end if;

  select * into offer from public.hommio_card_coupon_offers(p_customer,p_sn) where id=p_coupon;
  if not found or not offer.available then return 'unavailable'; end if;
  if offer.threshold > 0 then
    select coalesce(sum(points),0) into total from public.hommio_point_ledger where customer_id=p_customer and sn=p_sn;
    if total<offer.threshold then return 'points'; end if;
  end if;

  select * into ticket from public.fc_coupon_code code where code.customer_id=p_customer
    and code.campaign_id=campaign.campaign_id and (code.expires_at is null or code.expires_at>now())
    and case when campaign.distribution_mode='shared_code'
      then code.usage_mode='shared' and code.status in ('available','assigned')
      else code.usage_mode='unique' and code.status='available' end
    order by code.created_at,code.coupon_code_id limit 1 for update;
  if not found then return 'unavailable'; end if;
  -- Pass only the magnet. Optional Shopify identity is scoped to the browser.
  if campaign.distribution_mode='shared_code' then
    perform public.fc_finalize_shared_coupon_assignment(ticket.coupon_code_id,p_customer,campaign.campaign_id,
      null,magnet_key,null,null,null,'magnet','hommio_points_unlock',
      coalesce(ticket.shopify_discount_node_id,campaign.shopify_discount_node_id),ticket.shopify_redeem_code_id,
      least(ticket.expires_at,offer.expires_at));
  else
    perform public.fc_finalize_coupon_assignment(ticket.coupon_code_id,p_customer,campaign.campaign_id,
      null,magnet_key,null,null,null,'magnet','hommio_points_unlock',
      coalesce(ticket.shopify_discount_node_id,campaign.shopify_discount_node_id),ticket.shopify_redeem_code_id,
      least(ticket.expires_at,offer.expires_at));
  end if;
  insert into public.hommio_event(customer_id,sn,channel,name,occurred_at,properties)
    values(p_customer,p_sn,'dtc','claim_coupon',now(),jsonb_build_object('coupon_id',p_coupon));
  return 'claimed';
end $$;

revoke all on function public.hommio_card_coupon_offers(bigint,text), public.hommio_claim_card_coupon(bigint,text,uuid) from public,anon,authenticated;
grant execute on function public.hommio_card_coupon_offers(bigint,text), public.hommio_claim_card_coupon(bigint,text,uuid) to service_role;

notify pgrst, 'reload schema';
