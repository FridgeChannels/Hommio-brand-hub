alter table public.hommio_campaign
  add column if not exists priority integer not null default 3 check (priority between 1 and 99),
  add column if not exists draft_payload jsonb;

create index hommio_campaign_delivery_idx
  on public.hommio_campaign (customer_id, channel, starts_at, ends_at)
  where status = 'published';

create table public.hommio_campaign_banner_asset (
  customer_id bigint not null references public.customer(id),
  channel text not null check (channel in ('dtc', 'amazon')),
  image_url text not null,
  product_ids text[] not null,
  alt text not null,
  primary key (customer_id, channel, image_url)
);
alter table public.hommio_campaign_banner_asset enable row level security;

create or replace function public.hommio_save_campaign(
  p_customer_id bigint, p_id uuid, p_channel text, p_name text,
  p_starts_at timestamptz, p_ends_at timestamptz, p_priority integer,
  p_audience jsonb, p_blocks jsonb, p_draft jsonb
) returns uuid
language plpgsql set search_path = public, pg_temp as $$
declare
  campaign_id uuid := p_id;
  reward_survey_id uuid;
  conflicting_name text;
begin
  perform pg_advisory_xact_lock(hashtextextended('hommio_campaign:' || p_customer_id::text, 0));
  if p_draft is null then
    select (block->'payload'->>'surveyId')::uuid into reward_survey_id
    from jsonb_array_elements(p_blocks) block where block->>'block_type' = 'survey_coupon_reward';
    if reward_survey_id is not null then
      select c.name into conflicting_name
      from hommio_campaign c join hommio_content_block b on b.owner_id = c.id and b.customer_id = c.customer_id
      where c.customer_id = p_customer_id and c.channel = p_channel and c.status = 'published'
        and c.id is distinct from p_id and c.starts_at <= p_ends_at and c.ends_at >= p_starts_at
        and b.owner_type = 'campaign' and b.block_type = 'survey_coupon_reward'
        and b.payload->>'surveyId' = reward_survey_id::text limit 1;
      if found then raise exception 'This survey is already linked to % during this window', conflicting_name; end if;
    end if;
  end if;

  if p_id is null then
    insert into hommio_campaign (customer_id, channel, name, starts_at, ends_at, priority, status, draft_payload)
    values (p_customer_id, p_channel, p_name, p_starts_at, p_ends_at, p_priority,
      case when p_draft is null then 'published' else 'draft' end, p_draft)
    returning id into campaign_id;
  elsif p_draft is not null then
    update hommio_campaign set draft_payload = p_draft,
      name = case when status = 'draft' then p_name else name end
    where id = p_id and customer_id = p_customer_id and channel = p_channel;
    if not found then raise exception 'Campaign is not on this channel'; end if;
  else
    update hommio_campaign set name = p_name, starts_at = p_starts_at, ends_at = p_ends_at,
      priority = p_priority, status = 'published', draft_payload = null
    where id = p_id and customer_id = p_customer_id and channel = p_channel;
    if not found then raise exception 'Campaign is not on this channel'; end if;
  end if;
  if p_draft is not null then return campaign_id; end if;

  delete from hommio_audience_rule where customer_id = p_customer_id and owner_type = 'campaign' and owner_id = campaign_id;
  delete from hommio_content_block where customer_id = p_customer_id and owner_type = 'campaign' and owner_id = campaign_id;
  insert into hommio_audience_rule (customer_id, owner_type, owner_id, kind, box_id, dimension_key, operator, value)
    select p_customer_id, 'campaign', campaign_id, rule->>'kind', (rule->>'boxId')::uuid,
      rule->>'dimensionKey', 'eq', rule->>'value' from jsonb_array_elements(p_audience) rule;
  insert into hommio_content_block (customer_id, owner_type, owner_id, block_type, payload, sort)
    select p_customer_id, 'campaign', campaign_id, block->>'block_type', coalesce(block->'payload', '{}'::jsonb), pos - 1
    from jsonb_array_elements(p_blocks) with ordinality items(block, pos);
  return campaign_id;
end;
$$;

revoke all on function public.hommio_save_campaign(bigint, uuid, text, text, timestamptz, timestamptz, integer, jsonb, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.hommio_save_campaign(bigint, uuid, text, text, timestamptz, timestamptz, integer, jsonb, jsonb, jsonb) to service_role;

create table public.hommio_campaign_survey_completion (
  customer_id bigint not null,
  channel text not null check (channel in ('dtc', 'amazon')),
  sn text not null,
  survey_id uuid not null references public.hommio_survey(id),
  campaign_id uuid not null references public.hommio_campaign(id),
  coupon_id uuid not null references public.hommio_coupon(id),
  fc_user_id text not null references public.fc_user_identity(fc_user_id),
  submission_id uuid not null unique default gen_random_uuid(),
  submitted_at timestamptz not null default now(),
  assignment_id uuid references public.fc_coupon_assignment(assignment_id) on delete set null,
  issue_state text not null default 'pending' check (issue_state in ('pending', 'issued', 'failed')),
  primary key (customer_id, channel, sn, survey_id),
  foreign key (customer_id, sn) references public.hommio_card(customer_id, sn)
);
alter table public.hommio_campaign_survey_completion enable row level security;

create or replace function public.hommio_guard_campaign_survey_response()
returns trigger language plpgsql set search_path = public, pg_temp as $$
declare
  brand_id bigint;
  prior_submission uuid;
begin
  select customer_id into brand_id from hommio_survey where id = new.survey_id;
  perform pg_advisory_xact_lock_shared(hashtextextended('hommio_campaign:' || brand_id::text, 0));
  perform pg_advisory_xact_lock(hashtextextended(concat_ws(':', 'hommio_survey', brand_id, new.sn, new.survey_id), 0));
  select submission_id into prior_submission from hommio_campaign_survey_completion
    where customer_id = brand_id and sn = new.sn and survey_id = new.survey_id;
  if found then
    if new.submission_id is distinct from prior_submission then raise exception 'This card already completed this survey'; end if;
  elsif exists (
    select 1 from hommio_content_block b join hommio_campaign c on c.id = b.owner_id and c.customer_id = b.customer_id
    where b.customer_id = brand_id and b.owner_type = 'campaign' and b.block_type = 'survey_coupon_reward'
      and b.payload->>'surveyId' = new.survey_id::text and c.status = 'published' and now() between c.starts_at and c.ends_at
  ) then
    raise exception 'Complete this campaign survey on the consumer card';
  end if;
  return new;
end;
$$;

create trigger hommio_guard_campaign_survey_response before insert on public.hommio_survey_response
  for each row execute function public.hommio_guard_campaign_survey_response();

create or replace function public.hommio_submit_campaign_survey(
  p_customer_id bigint, p_channel text, p_sn text, p_survey_id uuid, p_campaign_id uuid,
  p_coupon_id uuid, p_fc_user_id text, p_magnet_id bigint, p_answers jsonb
) returns jsonb
language plpgsql set search_path = public, pg_temp as $$
declare
  completion hommio_campaign_survey_completion%rowtype;
  shopper fc_user_identity%rowtype;
  issuer fc_coupon_campaign%rowtype;
  coupon_code fc_coupon_code%rowtype;
  selected_assignment uuid;
  result jsonb;
  coupon_title text;
begin
  select * into shopper from fc_user_identity
    where fc_user_id = p_fc_user_id and magnet_id = p_magnet_id and customer_id = p_customer_id
      and shopify_customer_id is not null for update;
  if not found then raise exception 'Sign in on this card to complete the survey'; end if;
  perform pg_advisory_xact_lock_shared(hashtextextended('hommio_campaign:' || p_customer_id::text, 0));
  perform pg_advisory_xact_lock(hashtextextended(concat_ws(':', 'hommio_survey', p_customer_id, p_sn, p_survey_id), 0));

  select * into completion from hommio_campaign_survey_completion s
    where s.customer_id = p_customer_id and s.channel = p_channel and s.sn = p_sn and s.survey_id = p_survey_id;
  if found and completion.fc_user_id <> p_fc_user_id then return jsonb_build_object('state', 'completed'); end if;
  if completion.submission_id is null then
    if exists(select 1 from hommio_survey_response r where r.sn = p_sn and r.survey_id = p_survey_id) then
      return jsonb_build_object('state', 'completed');
    end if;
    if p_answers is null or not exists (
      select 1 from hommio_campaign c
        join hommio_content_block b on b.owner_id = c.id and b.customer_id = c.customer_id
        join hommio_survey s on s.id = p_survey_id and s.customer_id = c.customer_id and s.channel = c.channel
      where c.id = p_campaign_id and c.customer_id = p_customer_id and c.channel = p_channel
        and c.status = 'published' and now() between c.starts_at and c.ends_at
        and now() between s.starts_at and s.ends_at
        and b.owner_type = 'campaign' and b.block_type = 'survey_coupon_reward'
        and b.payload->>'surveyId' = p_survey_id::text and b.payload->>'couponId' = p_coupon_id::text
    ) then raise exception 'This card is outside the survey reward window'; end if;

    if exists (
      select 1 from jsonb_array_elements(p_answers) a
      where not exists(select 1 from hommio_survey_question q where q.id::text = a->>'questionId'
        and q.survey_id = p_survey_id and a->>'option' = any(q.options))
    ) or exists (
      select 1 from hommio_survey_question q where q.survey_id = p_survey_id and q.required
        and not exists(select 1 from jsonb_array_elements(p_answers) a where a->>'questionId' = q.id::text)
    ) or exists (
      select 1 from jsonb_array_elements(p_answers) a group by a->>'questionId' having count(*) > 1
    ) then raise exception 'Survey answers are invalid'; end if;

    insert into hommio_campaign_survey_completion (customer_id, channel, sn, survey_id, campaign_id, coupon_id, fc_user_id)
      values (p_customer_id, p_channel, p_sn, p_survey_id, p_campaign_id, p_coupon_id, p_fc_user_id) returning * into completion;
    insert into hommio_survey_response (survey_id, question_id, sn, answer, created_at, submission_id)
      select p_survey_id, (answer->>'questionId')::uuid, p_sn, answer->>'option', completion.submitted_at, completion.submission_id
      from jsonb_array_elements(p_answers) answer;
    insert into hommio_event (customer_id, channel, sn, name, occurred_at, properties)
      values (p_customer_id, p_channel, p_sn, 'complete_survey', completion.submitted_at,
        jsonb_build_object('survey_id', p_survey_id, 'submission_id', completion.submission_id));
  end if;

  select title into coupon_title from hommio_coupon where id = completion.coupon_id and customer_id = p_customer_id;
  if completion.issue_state <> 'issued' then
    begin
      select f.* into issuer from hommio_coupon c join fc_coupon_campaign f on f.customer_id = c.customer_id
        and (f.campaign_id = c.campaign_id or (c.campaign_id is null and f.shopify_discount_node_id = c.external_id))
      where c.id = completion.coupon_id and c.customer_id = p_customer_id and c.channel = p_channel
        and c.source = 'shopify' and c.enabled is true and coalesce(c.claim_limit, 1) > 0
        and now() >= coalesce(c.starts_at, '-infinity') and now() <= coalesce(c.ends_at, 'infinity')
        and f.status = 'active' and f.shopify_discount_node_id is not null
        and now() >= coalesce(f.starts_at, '-infinity') and now() <= coalesce(f.ends_at, 'infinity')
      order by f.campaign_id limit 1;
      if not found then raise exception 'Coupon source is unavailable'; end if;

      select a.assignment_id into selected_assignment from fc_coupon_assignment a join fc_coupon_code cc on cc.coupon_code_id = a.coupon_code_id
        where a.customer_id = p_customer_id and a.campaign_id = issuer.campaign_id
          and a.magnet_id = p_magnet_id and a.fc_user_id = p_fc_user_id
          and now() <= coalesce(cc.expires_at, 'infinity') and cc.status <> 'redeemed' order by a.assigned_at desc limit 1;
      if selected_assignment is null then
        select * into coupon_code from fc_coupon_code cc
          where cc.customer_id = p_customer_id and cc.campaign_id = issuer.campaign_id
            and (issuer.distribution_mode = 'shared_code' and cc.usage_mode = 'shared' and cc.status in ('available', 'assigned')
              or issuer.distribution_mode <> 'shared_code' and cc.usage_mode = 'unique' and cc.status = 'available')
            and now() <= coalesce(cc.expires_at, 'infinity')
          order by cc.created_at, cc.coupon_code_id limit 1 for update skip locked;
        if not found then raise exception 'No available coupon codes'; end if;
        if not fc_campaign_is_allocatable(p_customer_id, issuer.campaign_id, p_magnet_id) then raise exception 'Coupon limit reached'; end if;
        if issuer.distribution_mode = 'shared_code' then
          result := fc_finalize_shared_coupon_assignment(coupon_code.coupon_code_id, p_customer_id, issuer.campaign_id,
            p_fc_user_id, p_magnet_id, shopper.email, shopper.klaviyo_profile_id, shopper.shopify_customer_id, p_channel,
            'task_completed', coalesce(coupon_code.shopify_discount_node_id, issuer.shopify_discount_node_id),
            coupon_code.shopify_redeem_code_id, coalesce(coupon_code.expires_at, issuer.ends_at));
        else
          result := fc_finalize_coupon_assignment(coupon_code.coupon_code_id, p_customer_id, issuer.campaign_id,
            p_fc_user_id, p_magnet_id, shopper.email, shopper.klaviyo_profile_id, shopper.shopify_customer_id, p_channel,
            'task_completed', coalesce(coupon_code.shopify_discount_node_id, issuer.shopify_discount_node_id),
            coupon_code.shopify_redeem_code_id, coalesce(coupon_code.expires_at, issuer.ends_at));
        end if;
        selected_assignment := (result->'assignment'->>'assignment_id')::uuid;
      end if;
      if selected_assignment is null then raise exception 'Coupon was not assigned'; end if;
      update hommio_campaign_survey_completion set assignment_id = selected_assignment, issue_state = 'issued'
        where submission_id = completion.submission_id returning * into completion;
    exception when others then
      update hommio_campaign_survey_completion set issue_state = 'failed'
        where submission_id = completion.submission_id returning * into completion;
    end;
  end if;
  return jsonb_build_object('state', completion.issue_state, 'submissionId', completion.submission_id, 'couponTitle', coupon_title);
end;
$$;

revoke all on function public.hommio_submit_campaign_survey(bigint, text, text, uuid, uuid, uuid, text, bigint, jsonb) from public, anon, authenticated;
grant execute on function public.hommio_submit_campaign_survey(bigint, text, text, uuid, uuid, uuid, text, bigint, jsonb) to service_role;
