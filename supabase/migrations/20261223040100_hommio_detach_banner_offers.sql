-- Banner membership no longer grants a coupon or overrides a points threshold.
-- Keep explicit survey rewards, ordinary unlocks, stock checks and prior assignments.
create or replace function public.hommio_coupon_candidates(p_customer bigint,p_sn text,p_reward uuid)
returns table(id uuid, title text, threshold integer, expires_at timestamptz, available boolean)
language sql stable set search_path = pg_catalog, public, pg_temp as $$
  select c.id, c.title, case when c.claim_mode='points' then rule.points
      when c.claim_mode in ('direct','campaign') then 0 else rule.points end, least(c.ends_at, campaign.ends_at),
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
  where (case c.claim_mode
      when 'direct' then true
      when 'points' then rule.points > 0
      when 'campaign' then c.id=p_reward
      else rule.coupon_id is not null or c.id=p_reward end)
    -- Do not advertise or allow an ordinary claim while this card has the reward survey pending.
    -- Keep the regular offer for cards outside that audience and avoid reading unrelated surveys.
    and (p_reward=c.id or not exists (
      select from public.hommio_survey s
       where s.customer_id=p_customer and s.channel='dtc' and s.reward_coupon_id=c.id
         and coalesce(s.lifecycle_state,'scheduled')='scheduled' and s.starts_at<=now()
         and (s.ends_at is null or s.ends_at>now())
         and jsonb_array_length(public.hommio_earn_surveys(p_sn,s.id))>0
    ))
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

-- Older Coupons clients still request this map for retired campaign-only rules.
create or replace function public.hommio_active_coupon_campaigns(p_customer bigint)
returns jsonb language sql stable set search_path='' as $$
  select '{}'::jsonb
$$;
