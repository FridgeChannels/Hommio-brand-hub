-- Consumer-issued coupons share the existing FC inventory and belong to the registered magnet.
create function public.hommio_card_coupon_offers(p_customer bigint, p_sn text)
returns table(id uuid, title text, threshold integer, expires_at timestamptz, available boolean)
language sql stable set search_path = pg_catalog, public, pg_temp as $$
  select c.id, c.title, rule.points, least(c.ends_at, campaign.ends_at),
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
  join public.hommio_coupon_unlock rule on rule.coupon_id=c.id and rule.condition_key='points' and rule.audience='everyone'
  join public.fc_coupon_campaign campaign on campaign.customer_id=c.customer_id and campaign.campaign_id=c.campaign_id
  where card.customer_id=p_customer and card.magnet_id is not null and ctx.channel='dtc'
    and c.source='shopify' and c.enabled and (c.status is null or lower(c.status)='active')
    and (c.starts_at is null or c.starts_at<=now()) and (c.ends_at is null or c.ends_at>now())
    and campaign.status='active' and (campaign.starts_at is null or campaign.starts_at<=now())
    and (campaign.ends_at is null or campaign.ends_at>now())
    and not exists(select 1 from public.hommio_integration i where i.customer_id=p_customer and i.provider='toki' and i.status='ready')
    and not exists(select 1 from public.fc_coupon_campaign_segments s where s.customer_id=p_customer and s.campaign_id=campaign.campaign_id and s.status='active')
    and not exists(select 1 from public.fc_coupon_assignment a where a.customer_id=p_customer
      and a.campaign_id=campaign.campaign_id and a.magnet_id=card.magnet_id)
  order by rule.points, c.title, c.id
$$;

create function public.hommio_claim_card_coupon(p_customer bigint, p_sn text, p_coupon uuid)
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
  select coalesce(sum(points),0) into total from public.hommio_point_ledger where customer_id=p_customer and sn=p_sn;
  if total<offer.threshold then return 'points'; end if;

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

revoke all on function public.hommio_card_coupon_offers(bigint,text), public.hommio_claim_card_coupon(bigint,text,uuid)
  from public, anon, authenticated;
grant execute on function public.hommio_card_coupon_offers(bigint,text), public.hommio_claim_card_coupon(bigint,text,uuid) to service_role;
