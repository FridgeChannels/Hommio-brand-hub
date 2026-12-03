-- Drafts are independent of the published audience, schedule and Banner.
alter table public.hommio_campaign
  drop constraint hommio_campaign_status_check,
  add constraint hommio_campaign_status_check check (status in ('draft','published','paused','ended')),
  add column description text,
  add column revision integer not null default 0,
  add column updated_at timestamptz,
  add column creation_key uuid,
  add constraint hommio_campaign_creation_key_unique unique (customer_id,channel,creation_key);

create function public.hommio_touch_campaign()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.revision := old.revision + 1;
  new.updated_at := now();
  return new;
end
$$;
create trigger hommio_touch_campaign before update on public.hommio_campaign
  for each row execute function public.hommio_touch_campaign();
revoke all on function public.hommio_touch_campaign() from public,anon,authenticated;

create function public.hommio_campaign_v11_matches(
  p_customer bigint,p_channel text,p_sn text,p_box uuid,p_rules jsonb
) returns boolean language sql stable set search_path = '' as $$
  select
    (not exists(select from jsonb_array_elements(p_rules) r where r->>'kind'='batch')
      or exists(select from jsonb_array_elements(p_rules) r where r->>'kind'='batch' and r->>'boxId'=p_box::text))
    and not exists(
      select from jsonb_array_elements(p_rules) r
      where r->>'kind'='dimension' and not exists(
        select from public.hommio_dimension_value d join public.hommio_dimension_def f on f.key=d.dimension_key
        where (d.customer_id,d.sn,d.dimension_key)=(p_customer,p_sn,r->>'dimensionKey')
          and lower(d.value)=lower(r->>'value') and f.filterable and f.requires='always'
          and p_channel=any(f.channels) and coalesce(r->>'operator','eq')='eq'
          and f.key in ('shopping_ingredient','amazon_asin')
      )
    )
$$;

create function public.hommio_campaign_v11_counts(p_customer bigint,p_channel text)
returns jsonb language sql stable set search_path = '' as $$
  with campaign_rules as (
    select k.id, case when k.status='draft' then k.draft_payload->'audience' else (
      select coalesce(jsonb_agg(jsonb_build_object('kind',r.kind,'boxId',r.box_id,
        'dimensionKey',r.dimension_key,'value',r.value,'operator',r.operator)),'[]'::jsonb)
      from public.hommio_audience_rule r where (r.customer_id,r.owner_type,r.owner_id)=(k.customer_id,'campaign',k.id)
    ) end as rules,k.status,k.draft_payload->>'audienceMode' as mode
    from public.hommio_campaign k where (k.customer_id,k.channel)=(p_customer,p_channel)
  ), cards as (
    select c.sn,c.box_id
    from public.hommio_card c join public.hommio_box b on (c.customer_id,c.box_id)=(b.customer_id,b.id)
    join public.hommio_order_channel o on (b.customer_id,b.order_id)=(o.customer_id,o.order_id)
    where c.customer_id=p_customer and o.channel=p_channel
  )
  select coalesce(jsonb_object_agg(k.id,(select count(*) from cards c
    where public.hommio_campaign_v11_matches(p_customer,p_channel,c.sn,c.box_id,k.rules))),'{}'::jsonb)
  from campaign_rules k
  where jsonb_typeof(k.rules)='array' and (k.status<>'draft' or k.mode='all' or jsonb_array_length(k.rules)>0)
$$;

create function public.hommio_change_campaign(
  p_customer bigint,p_channel text,p_action text,p_id uuid,p_revision integer,p_data jsonb
) returns jsonb language plpgsql set search_path = '' as $$
declare
  prior public.hommio_campaign%rowtype;
  changed public.hommio_campaign%rowtype;
  target_id uuid := p_id;
  operation uuid;
  starts timestamptz;
  ends timestamptz;
  published_id uuid;
  banner jsonb;
  reward jsonb;
  rules jsonb;
  blocks jsonb;
  rank_order integer;
  campaign_name text;
  checked_at timestamptz;
begin
  if p_channel is null or p_channel not in ('dtc','amazon')
    or p_action is null or p_action not in ('draft','publish','pause','resume','end')
    or jsonb_typeof(p_data) is distinct from 'object'
  then raise exception 'Invalid campaign action.' using errcode='22023'; end if;

  perform pg_advisory_xact_lock(hashtextextended('hommio_campaign:' || p_customer::text,0));
  checked_at := clock_timestamp();
  if p_id is null then
    operation := (p_data->>'creationKey')::uuid;
    if p_action not in ('draft','publish') or operation is null then
      raise exception 'Choose a campaign or supply its creation key.' using errcode='22023';
    end if;
    select * into changed from public.hommio_campaign where (customer_id,channel,creation_key)=(p_customer,p_channel,operation);
    if found then
      return jsonb_build_object('id',changed.id,'status',changed.status,'revision',changed.revision);
    end if;
  else
    select * into prior from public.hommio_campaign where (id,customer_id,channel)=(p_id,p_customer,p_channel) for update;
    if not found then raise exception 'Campaign not found in this channel.' using errcode='P0002'; end if;
    if prior.revision is distinct from p_revision then
      raise exception 'This campaign changed. Refresh and try again.' using errcode='55000';
    end if;
  end if;

  if p_action in ('draft','publish') then
    campaign_name := btrim(p_data->>'name');
    if nullif(campaign_name,'') is null or char_length(campaign_name)>100 then
      raise exception 'Enter a campaign name of up to 100 characters.' using errcode='22023';
    end if;
    if prior.status='ended' then raise exception 'Ended campaigns are read-only.' using errcode='55000'; end if;
  end if;

  if p_action='draft' then
    target_id:=public.hommio_save_campaign(p_customer,p_id,p_channel,campaign_name,
      coalesce(prior.starts_at,checked_at),coalesce(prior.ends_at,checked_at),
      coalesce(prior.priority,3),'[]'::jsonb,'[]'::jsonb,p_data-'creationKey');
  elsif p_action='publish' then
    starts:=nullif(p_data->>'startsAt','')::timestamptz;
    ends:=nullif(p_data->>'endsAt','')::timestamptz;
    rank_order:=(p_data->>'priority')::integer;
    rules:=p_data->'audience';
    banner:=p_data->'banner';
    reward:=p_data->'surveyReward';
    if starts is null or ends is null or ends<=greatest(starts,checked_at)
      or rank_order is null or rank_order not between 1 and 99
      or jsonb_typeof(rules) is distinct from 'array' or jsonb_typeof(banner) is distinct from 'object'
    then raise exception 'Check the campaign dates, priority, audience and Banner.' using errcode='22023'; end if;
    if (p_data->>'audienceMode'='all' and jsonb_array_length(rules)<>0)
      or (p_data->>'audienceMode'='conditions' and jsonb_array_length(rules)=0)
      or coalesce(p_data->>'audienceMode','') not in ('all','conditions')
      or exists (
        select from jsonb_array_elements(rules) r
        where not coalesce(
          r->>'kind'='batch' and exists (
            select from public.hommio_box b join public.hommio_order_channel o using(customer_id,order_id)
            where (b.id::text,b.customer_id,o.channel)=(r->>'boxId',p_customer,p_channel)
          )
          or r->>'kind'='dimension' and nullif(btrim(r->>'value'),'') is not null and char_length(r->>'value')<=160
             and exists (
               select from public.hommio_dimension_def f where f.key=r->>'dimensionKey'
                 and f.filterable and f.requires='always' and p_channel=any(f.channels)
                 and (f.key='shopping_ingredient' or (f.key='amazon_asin' and p_channel='amazon' and r->>'value' ~* '^[a-z0-9]{10}$'))
             ),false)
      )
    then raise exception 'Choose all cards or valid audience conditions in this channel.' using errcode='22023'; end if;

    if nullif(btrim(banner->>'alt'),'') is null or not exists (
      select from public.hommio_campaign_banner_asset a
      where (a.customer_id,a.channel,a.image_url)=(p_customer,p_channel,banner->>'imageUrl')
    ) then raise exception 'Upload or generate a Banner image for this channel.' using errcode='22023'; end if;

    if banner->>'destinationType'='product' then
      if nullif(banner->>'url','') is not null or not exists (
        select from public.hommio_product p
        where (p.id::text,p.customer_id,p.channel)=(banner->>'productId',p_customer,p_channel)
          and p.status is distinct from 'draft' and p.status is distinct from 'archived'
          and p.url ~* '^https://[^/?#[:space:]@]+([/?#]|$)'
      ) then raise exception 'Choose an available product from this channel.' using errcode='22023'; end if;
    elsif banner->>'destinationType'='activity' then
      if nullif(banner->>'productId','') is not null or
        coalesce(banner->>'url','') !~* '^https://[^/?#[:space:]@]+([/?#]|$)'
      then raise exception 'Enter one HTTPS activity link.' using errcode='22023'; end if;
    else raise exception 'Choose one Banner destination.' using errcode='22023'; end if;

    blocks := jsonb_build_array(jsonb_build_object('block_type','hero','payload',banner || jsonb_build_object('title',campaign_name)));
    if reward is not null and reward<>'null'::jsonb then
      if p_channel<>'dtc' or not exists (
        select from public.hommio_survey s
        join public.hommio_coupon c on (c.customer_id,c.channel)=(s.customer_id,s.channel)
        join public.fc_coupon_campaign issuing on issuing.customer_id=c.customer_id and issuing.status='active'
          and (issuing.campaign_id=c.campaign_id or (c.campaign_id is null and issuing.shopify_discount_node_id=c.external_id))
        where (s.id::text,s.customer_id,s.channel)=(reward->>'surveyId',p_customer,p_channel)
          and c.id::text=reward->>'couponId' and c.source='shopify' and c.enabled and c.claim_limit is distinct from 0
          and coalesce(to_jsonb(s)->>'lifecycle_state','scheduled')='scheduled'
          and s.starts_at is not null and s.ends_at>checked_at
      ) then raise exception 'Choose a published survey and an issuable DTC coupon.' using errcode='22023'; end if;
      blocks := blocks || jsonb_build_array(jsonb_build_object('block_type','survey_coupon_reward','payload',reward));
    end if;
    published_id:=public.hommio_save_campaign(p_customer,p_id,p_channel,campaign_name,starts,ends,rank_order,rules,blocks,null);
    target_id:=published_id;
    update public.hommio_campaign set description=nullif(btrim(p_data->>'description'),'') where id=target_id;
  else
    if prior.status not in ('published','paused') or prior.ends_at<=checked_at
      or (p_action='pause' and prior.status<>'published')
      or (p_action='resume' and prior.status<>'paused')
    then raise exception 'The campaign cannot change from its current status.' using errcode='55000'; end if;
    if p_action='resume' and exists (
      select from public.hommio_content_block ours
      join public.hommio_content_block theirs on theirs.customer_id=ours.customer_id and theirs.owner_type='campaign'
        and theirs.block_type='survey_coupon_reward' and theirs.payload->>'surveyId'=ours.payload->>'surveyId'
      join public.hommio_campaign other on (other.id,other.customer_id,other.channel)=(theirs.owner_id,p_customer,p_channel)
      where (ours.customer_id,ours.owner_type,ours.owner_id,ours.block_type)=(p_customer,'campaign',p_id,'survey_coupon_reward')
        and other.status='published' and other.id<>p_id and other.starts_at<=prior.ends_at and other.ends_at>=prior.starts_at
    ) then raise exception 'The survey reward is already in a campaign during this window.' using errcode='55000'; end if;
    update public.hommio_campaign set status=case p_action when 'pause' then 'paused' when 'end' then 'ended' else 'published' end
      where id=target_id;
  end if;
  if operation is not null then
    update public.hommio_campaign set creation_key=operation where id=target_id;
  end if;
  select * into changed from public.hommio_campaign where id=target_id;
  return jsonb_build_object('id',changed.id,'status',changed.status,'revision',changed.revision);
end
$$;

revoke all on function public.hommio_campaign_v11_matches(bigint,text,text,uuid,jsonb),
  public.hommio_campaign_v11_counts(bigint,text),public.hommio_change_campaign(bigint,text,text,uuid,integer,jsonb)
  from public,anon,authenticated;
grant execute on function public.hommio_campaign_v11_matches(bigint,text,text,uuid,jsonb),
  public.hommio_campaign_v11_counts(bigint,text),public.hommio_change_campaign(bigint,text,text,uuid,integer,jsonb)
  to service_role;

create function public.hommio_campaign_v11_options(p_customer bigint,p_channel text)
returns jsonb language sql stable set search_path = '' as $$
  with boxes as (
    select b.id,b.box_code,b.order_id
    from public.hommio_box b join public.hommio_order_channel o using(customer_id,order_id)
    where b.customer_id=p_customer and o.channel=p_channel
  ), observed as (
    select distinct d.dimension_key,d.value
    from public.hommio_dimension_value d join public.hommio_card c using(customer_id,sn)
    join boxes b on b.id=c.box_id
    where d.customer_id=p_customer and nullif(btrim(d.value),'') is not null
  ), dimensions as (
    select f.key,f.label,coalesce(jsonb_agg(o.value order by o.value) filter(where o.value is not null),'[]'::jsonb) as values
    from public.hommio_dimension_def f left join observed o on o.dimension_key=f.key
    where f.filterable and f.requires='always' and p_channel=any(f.channels)
      and f.key in ('shopping_ingredient','amazon_asin')
    group by f.key,f.label
  )
  select jsonb_build_object(
    'batches',coalesce((select jsonb_agg(jsonb_build_object('id',id,'label',box_code,'orderId',order_id) order by box_code,id) from boxes),'[]'::jsonb),
    'dimensions',coalesce((select jsonb_agg(to_jsonb(dimensions) order by label,key) from dimensions),'[]'::jsonb)
  )
$$;
revoke all on function public.hommio_campaign_v11_options(bigint,text) from public,anon,authenticated;
grant execute on function public.hommio_campaign_v11_options(bigint,text) to service_role;

create function public.hommio_campaign_v11_list(p_customer bigint,p_channel text)
returns jsonb language sql stable set search_path = '' as $$
  with campaigns as (
    select k.id,k.name,k.description,k.priority,k.status,k.revision,k.updated_at,k.starts_at,k.ends_at,k.draft_payload,
      coalesce((select jsonb_agg(
        case r.kind when 'batch' then jsonb_build_object('kind','batch','boxId',r.box_id)
          else jsonb_build_object('kind','dimension','dimensionKey',r.dimension_key,'value',r.value) end
        order by r.kind,r.id)
        from public.hommio_audience_rule r where (r.customer_id,r.owner_type,r.owner_id)=(k.customer_id,'campaign',k.id)), '[]') as audience,
      coalesce((select jsonb_agg(jsonb_build_object('block_type',b.block_type,'payload',b.payload) order by b.sort,b.id)
        from public.hommio_content_block b where (b.customer_id,b.owner_type,b.owner_id)=(k.customer_id,'campaign',k.id)
          and b.block_type in ('hero','banner','survey_coupon_reward')), '[]') as blocks
    from public.hommio_campaign k where (k.customer_id,k.channel)=(p_customer,p_channel)
  )
  select coalesce(jsonb_agg(jsonb_build_object('id',id,'name',name,'description',description,'priority',priority,'status',status,
    'revision',revision,'updatedAt',updated_at,'startsAt',starts_at,'endsAt',ends_at,'draft',draft_payload,'audience',audience,
    'blocks',blocks) order by updated_at desc nulls last,starts_at desc,id),'[]'::jsonb)
  from campaigns
$$;
revoke all on function public.hommio_campaign_v11_list(bigint,text) from public,anon,authenticated;
grant execute on function public.hommio_campaign_v11_list(bigint,text) to service_role;
