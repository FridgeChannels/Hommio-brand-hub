-- Keep imported rows and past assignments. Restoration does not restart distribution.
alter table public.hommio_coupon
  add column archived_at timestamptz,
  add column published_once boolean not null default false,
  add constraint hommio_archived_is_disabled check (archived_at is null or enabled is false);
update public.hommio_coupon c set published_once=true
 where c.source='shopify' and (c.enabled or c.claim_mode in ('campaign','points') or exists(select from public.fc_coupon_assignment a
   where (a.customer_id,a.campaign_id)=(c.customer_id,c.campaign_id)));

create function public.hommio_coupon_publication() returns trigger language plpgsql set search_path='' as $$
begin
  if new.archived_at is not null and (new.enabled or (tg_op='UPDATE' and old.archived_at is not null)) then
    raise exception 'Restore the archived coupon before editing.' using errcode='55000';
  end if;
  if new.enabled then new.published_once:=true; end if;
  return new;
end $$;
create trigger hommio_coupon_publication before insert or update of enabled,claim_mode on public.hommio_coupon
  for each row execute function public.hommio_coupon_publication();

create function public.hommio_archive_coupon(p_customer bigint,p_coupon uuid,p_archived boolean)
returns boolean language plpgsql set search_path='' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('hommio-points:'||p_customer::text,0));
  if p_archived is null or public.hommio_toki_program(p_customer,'dtc') or exists(
    select from public.hommio_integration where customer_id=p_customer and provider='toki' and status='ready')
    then raise exception 'Coupon cannot be changed.' using errcode='55000'; end if;
  update public.hommio_coupon c set archived_at=case when p_archived then now() end, enabled=false
  where (c.customer_id,c.channel,c.source,c.id)=(p_customer,'dtc','shopify',p_coupon)
    and c.external_id<>'shopify-welcome' and (c.archived_at is null)=p_archived
    and not exists(select from public.hommio_coupon_unlock u where u.coupon_id=c.id and not u.writable);
  if not found then raise exception 'Coupon changed or is read-only. Refresh and try again.' using errcode='55000'; end if;
  return true;
end $$;

create function public.hommio_active_coupon_campaigns(p_customer bigint)
returns jsonb language sql stable set search_path='' as $$
  select coalesce(jsonb_object_agg(id,n),'{}') from (
    select g#>>'{experience,couponId}' id,count(distinct c.id) n
    from public.hommio_campaign c cross join lateral jsonb_array_elements(c.sn_groups) g
    where c.customer_id=p_customer and c.channel='dtc' and c.status='published'
      and now() between c.starts_at and c.ends_at and g#>>'{experience,couponId}' is not null
    group by 1
  ) totals
$$;

alter table public.hommio_survey add column reward_coupon_id uuid references public.hommio_coupon(id);
create index hommio_survey_reward_lookup on public.hommio_survey(customer_id,reward_coupon_id)
  where reward_coupon_id is not null;
-- Use the existing survey writer for its locks, version checks, question and audience validation.
create function public.hommio_change_reward_survey(p_customer bigint,p_channel text,p_action text,p_id uuid,p_revision integer,p_data jsonb)
returns jsonb language plpgsql set search_path='' as $$
declare
  result jsonb;
  saved public.hommio_survey;
  reward uuid;
begin
  perform pg_advisory_xact_lock(hashtextextended('hommio_campaign:'||p_customer::text,0));
  if p_channel<>'dtc' then raise exception 'DTC surveys only.' using errcode='22023'; end if;
  if p_action='copy' or (p_action='save' and p_id is null) then
    select * into saved from public.hommio_survey where customer_id=p_customer and channel=p_channel
      and creation_key=(p_data->>'creationKey')::uuid;
    if found then return jsonb_build_object('id',saved.id,'revision',saved.revision); end if;
  end if;
  if p_action='copy' then
    result:=public.hommio_sn_edit_survey(p_customer,p_channel,p_action,p_id,p_revision,p_data);
  else
    result:=public.hommio_change_survey(p_customer,p_channel,p_action,p_id,p_revision,p_data);
  end if;
  select * into strict saved from public.hommio_survey where id=(result->>'id')::uuid
    and customer_id=p_customer and channel=p_channel for update;
  reward:=saved.reward_coupon_id;
  if p_action='save' and p_data ? 'rewardCouponId' then reward:=(p_data->>'rewardCouponId')::uuid;
  elsif p_action='copy' then
    select reward_coupon_id into reward from public.hommio_survey where id=p_id and customer_id=p_customer and channel=p_channel;
  end if;
  if reward is not null and (public.hommio_toki_program(p_customer,p_channel)
    or exists(select from public.hommio_integration where customer_id=p_customer and provider='toki' and status='ready')
    or not exists(select from public.hommio_coupon c join public.fc_coupon_campaign f
      on (f.customer_id,f.campaign_id)=(c.customer_id,c.campaign_id)
      where (c.id,c.customer_id,c.channel,c.source)=(reward,p_customer,p_channel,'shopify')
        and c.enabled and c.archived_at is null and c.claim_limit is distinct from 0
        and lower(coalesce(c.status,'active'))='active' and f.status='active'
        and (least(c.ends_at,f.ends_at) is null or least(c.ends_at,f.ends_at)>now())
        and (greatest(c.starts_at,f.starts_at) is null or greatest(c.starts_at,f.starts_at)<=now())
        and exists(select from public.fc_coupon_code t where (t.customer_id,t.campaign_id)=(c.customer_id,c.campaign_id)
          and (t.expires_at is null or t.expires_at>now()) and case when f.distribution_mode='shared_code'
            then t.usage_mode='shared' and t.status in ('available','assigned')
            else t.usage_mode='unique' and t.status='available' end))) then
    raise exception 'Choose an active coupon with available codes.' using errcode='22023';
  end if;
  if reward is distinct from saved.reward_coupon_id then
    update public.hommio_survey set reward_coupon_id=reward where id=saved.id returning * into saved;
  end if;
  return result||jsonb_build_object('revision',saved.revision);
end $$;

-- Factor the 20261222113000 logic into internal routines. A survey qualifies only
-- its selected campaign coupon. A points coupon always requires its threshold.
create function public.hommio_coupon_candidates(p_customer bigint,p_sn text,p_reward uuid)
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
      when 'campaign' then audience.offered or c.id=p_reward
      else audience.offered or rule.coupon_id is not null or c.id=p_reward end)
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


create function public.hommio_issue_coupon(p_customer bigint,p_sn text,p_coupon uuid,p_survey_reward boolean)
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

  select * into offer from public.hommio_coupon_candidates(p_customer,p_sn,case when p_survey_reward then p_coupon end) where id=p_coupon;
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

create or replace function public.hommio_card_coupon_offers(p_customer bigint,p_sn text)
returns table(id uuid,title text,threshold integer,expires_at timestamptz,available boolean)
language sql stable set search_path='' as $$
 select * from public.hommio_coupon_candidates(p_customer,p_sn,null)
$$;
create or replace function public.hommio_claim_card_coupon(p_customer bigint,p_sn text,p_coupon uuid)
returns text language sql set search_path='' as $$
 select public.hommio_issue_coupon(p_customer,p_sn,p_coupon,false)
$$;

-- The submit RPC inserts this event after storing the validated response and points.
-- Raising here rolls back all three writes. The existing issuer locks the pool and
-- deduplicates by campaign and magnet even across repeated eligible submissions.
create function public.hommio_issue_survey_reward() returns trigger language plpgsql set search_path='' as $$
declare reward uuid; outcome text;
begin
  select s.reward_coupon_id into reward from public.hommio_survey s
    where s.id=(new.properties->>'survey_id')::uuid and s.customer_id=new.customer_id and s.channel='dtc'
      and s.reward_coupon_id is not null and exists(
        select from public.hommio_survey_response r where r.survey_id=s.id and r.sn=new.sn
          and r.submission_id=(new.properties->>'submission_id')::uuid);
  if reward is null or public.hommio_toki_program(new.customer_id,'dtc') then return new; end if;
  outcome:=public.hommio_issue_coupon(new.customer_id,new.sn,reward,true);
  if outcome is distinct from 'claimed' then
    raise exception 'Survey coupon unavailable' using errcode='HC001',detail=outcome;
  end if;
  return new;
end $$;
create trigger hommio_issue_survey_reward after insert on public.hommio_event for each row
 when (new.channel='dtc' and new.name='complete_survey' and new.properties ? 'points_awarded'
   and new.properties ? 'submission_id') execute function public.hommio_issue_survey_reward();

revoke all on function public.hommio_archive_coupon(bigint,uuid,boolean),public.hommio_active_coupon_campaigns(bigint),
 public.hommio_change_reward_survey(bigint,text,text,uuid,integer,jsonb),public.hommio_coupon_candidates(bigint,text,uuid),
 public.hommio_issue_coupon(bigint,text,uuid,boolean),public.hommio_issue_survey_reward(),public.hommio_coupon_publication()
 from public,anon,authenticated;
grant execute on function public.hommio_archive_coupon(bigint,uuid,boolean),public.hommio_active_coupon_campaigns(bigint),
 public.hommio_change_reward_survey(bigint,text,text,uuid,integer,jsonb),public.hommio_coupon_candidates(bigint,text,uuid),
 public.hommio_issue_coupon(bigint,text,uuid,boolean) to service_role;
notify pgrst,'reload schema';
