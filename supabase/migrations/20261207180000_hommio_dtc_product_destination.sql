-- A DTC product Banner opens catalog details by product ID. Its storefront link is optional.
create or replace function public.hommio_change_campaign_config(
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
          or r->>'kind'='dimension' and r->>'dimensionKey'='membership_tier' and public.hommio_toki_program(p_customer,p_channel)
            and exists(select from public.hommio_toki_tier t where t.customer_id=p_customer and t.name=r->>'value')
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
          and (p_channel='dtc' or p.url ~* '^https://[^/?#[:space:]@]+([/?#]|$)')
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

create or replace function public.hommio_change_sn_campaign(p_customer bigint,p_channel text,p_action text,p_id uuid,p_revision integer,p_data jsonb)
returns jsonb language plpgsql set search_path='' as $$
declare groups jsonb:=p_data->'audienceGroups'; exp jsonb; outcome jsonb; target uuid; summary jsonb; prior public.hommio_campaign;
begin
 if p_data->>'audienceMode' is distinct from 'groups' or p_action not in ('draft','publish')
   or jsonb_typeof(groups) is distinct from 'array' or jsonb_array_length(groups)>20 then
   raise exception 'Invalid grouped campaign.' using errcode='22023'; end if;
 if p_action='draft' then return public.hommio_change_campaign(p_customer,p_channel,p_action,p_id,p_revision,p_data); end if;
 perform pg_advisory_xact_lock(hashtextextended('hommio_campaign:'||p_customer::text,0));
 if p_id is null then
   select * into prior from public.hommio_campaign where (customer_id,channel,creation_key)=(p_customer,p_channel,(p_data->>'creationKey')::uuid);
   if found then return jsonb_build_object('id',prior.id,'status',prior.status,'revision',prior.revision);end if;
 end if;
 perform public.hommio_sn_validate_groups(groups);
 for exp in select g->'experience' from jsonb_array_elements(groups) g loop
   if coalesce(exp->>'destinationType','') not in ('product','activity') or
     (exp->>'destinationType'='activity' and coalesce(exp->>'url','') !~* '^https://[^/?#[:space:]@]+([/?#]|$)') or
     (exp->>'destinationType'='product' and not exists(select from public.hommio_product p where
       (p.customer_id,p.channel,p.id::text)=(p_customer,p_channel,exp->>'productId') and (p_channel='dtc' or p.url ~* '^https://[^/?#[:space:]@]+([/?#]|$)')
       and p.status is distinct from 'draft' and p.status is distinct from 'archived')) or length(exp->>'title')>100 or length(exp->>'detail')>120 then
     raise exception 'Choose a valid experience for each audience.' using errcode='22023';end if;
   if nullif(exp->>'couponId','') is not null and not exists(
     select from public.hommio_sn_coupons(p_customer,p_channel,greatest(now(),(p_data->>'startsAt')::timestamptz)) c where c.id::text=exp->>'couponId'
       and (p_channel<>'amazon' or exists(select from public.hommio_coupon_asin a join public.hommio_product p on upper(a.asin)=upper(p.asin)
         where a.coupon_id=c.id and (p.id::text,p.customer_id,p.channel)=(exp->>'productId',p_customer,p_channel) and exp->>'destinationType'='product'))
   ) then raise exception 'Choose an eligible coupon in this channel.' using errcode='22023'; end if;
 end loop;
 summary:=public.hommio_sn_preview(p_customer,p_channel,groups);
 exp:=groups->0->'experience';
 outcome:=public.hommio_change_campaign(p_customer,p_channel,'publish',p_id,p_revision,p_data||jsonb_build_object(
   'audienceMode','all','audience','[]'::jsonb,'surveyReward',null,'banner',public.hommio_sn_banner(p_data->'banner',exp,p_data->>'name')));
 target:=(outcome->>'id')::uuid;
 insert into public.hommio_audience_rule(customer_id,owner_type,owner_id,kind,dimension_key,operator,value)
   values(p_customer,'campaign',target,'dimension','sn_group_gate','eq','groups');
 update public.hommio_campaign set sn_groups=groups,sn_publish_summary=summary where id=target returning revision into p_revision;
 return outcome||jsonb_build_object('revision',p_revision);
end $$;

create or replace function public.hommio_audience_review(p_customer bigint,p_channel text,p_data jsonb,p_include_members boolean)
returns jsonb language plpgsql stable set search_path='' as $$
declare evaluated jsonb; row jsonb; exp jsonb; report jsonb; faults text[]:='{}'; name text; at_time timestamptz;
begin
  evaluated:=public.hommio_audience_evaluate(p_customer,p_channel,p_data->'audienceGroups',p_include_members);
  report:=evaluated->'summary';
  at_time:=greatest(now(),nullif(p_data->>'startsAt','')::timestamptz);
  if jsonb_array_length(report->'groups')=0 then faults:=array_append(faults,'Confirm at least one audience group.'); end if;
  for row in select value from jsonb_array_elements(p_data->'audienceGroups') loop
    name:=row->>'name';
    if exists(select from jsonb_array_elements(report->'groups') g where g->>'id'=row->>'id'
      and ((g->>'error') is not null or (g->>'final')::integer<(report->>'minimumPublish')::integer)) then
      faults:=array_append(faults,name||' needs at least '||(report->>'minimumPublish')||' eligible households after exclusions and priority.');
    end if;
    exp:=row->'experience';
    if jsonb_typeof(exp) is distinct from 'object' or coalesce(exp->>'destinationType','') not in ('activity','product')
      or coalesce(length(btrim(exp->>'title')),0)>100 or coalesce(length(exp->>'detail'),0)>120
      or (exp->>'destinationType'='activity' and coalesce(exp->>'url','') !~* '^https://[^/?#[:space:]@]+([/?#]|$)')
      or (exp->>'destinationType'='product' and not exists (
        select from public.hommio_product p where (p.id::text,p.customer_id,p.channel)=(exp->>'productId',p_customer,p_channel)
          and p.status is distinct from 'draft' and p.status is distinct from 'archived'
          and (p_channel='dtc' or p.url ~* '^https://[^/?#[:space:]@]+([/?#]|$)'))) then
      faults:=array_append(faults,name||' needs an available experience destination.');
    end if;
    if nullif(exp->>'couponId','') is not null then
      if not exists (
        select from public.hommio_audience_coupons(p_customer,p_channel,at_time) c where c.id::text=exp->>'couponId'
      ) then faults:=array_append(faults,name||' has an unavailable coupon.');
      elsif p_channel='amazon' and not exists (
        select from public.hommio_product p join public.hommio_coupon_asin a on upper(a.asin)=upper(p.asin)
        where (p.id::text,p.customer_id,p.channel)=(exp->>'productId',p_customer,p_channel)
          and a.coupon_id::text=exp->>'couponId' and exp->>'destinationType'='product'
      ) then faults:=array_append(faults,name||' must link to a product eligible for its Amazon coupon.');
      end if;
    end if;
  end loop;
  return evaluated||jsonb_build_object('issues',to_jsonb(faults));
end
$$;

create or replace function public.hommio_for_you_scene(p_customer bigint,p_channel text,p_brand text,p_sn text,p_box uuid,p_tier text,
 p_facts jsonb,p_at timestamptz,p_override jsonb) returns jsonb language sql stable set search_path='' as $$
with candidates as materialized (
 select k.id,k.name,k.priority,k.starts_at,k.ends_at,k.sn_groups as groups,false as draft
 from public.hommio_campaign k where (k.customer_id,k.channel)=(p_customer,p_channel) and k.status='published'
 and k.id is distinct from (p_override->>'id')::uuid and (p_sn is null or p_at between k.starts_at and k.ends_at)
 union all
 select (p_override->>'id')::uuid,p_override->>'name',(p_override->>'priority')::integer,
   (p_override->>'startsAt')::timestamptz,(p_override->>'endsAt')::timestamptz,
   case when p_override->>'audienceMode'='groups' then p_override->'audienceGroups' end,true where p_override is not null
), rules as (
 select k.id,r.kind,r.box_id::text as box,r.dimension_key as key,r.operator,r.value
 from candidates k join public.hommio_audience_rule r on (r.customer_id,r.owner_type,r.owner_id)=(p_customer,'campaign',k.id)
 where not k.draft and k.groups is null
 union all
 select k.id,r->>'kind',r->>'boxId',r->>'dimensionKey','eq',r->>'value' from candidates k
 cross join lateral jsonb_array_elements(p_override->'audience') r where k.draft and k.groups is null
), legacy as (
 select k.id,
   (not exists(select from rules r where r.id=k.id and r.kind='batch') or
    exists(select from rules r where r.id=k.id and r.kind='batch' and r.box=p_box::text)) as box_ok,
   not exists(select from rules r where r.id=k.id and r.kind='dimension'
    and not coalesce(r.key='membership_tier' and r.operator='eq' and lower(r.value)=lower(p_tier),false)
    and not exists(select from public.hommio_dimension_def f where f.key=r.key and f.filterable and f.requires='always'
      and p_channel=any(f.channels) and r.operator='eq' and f.key in ('shopping_ingredient','amazon_asin') and (
      (p_sn is not null and exists(select from public.hommio_dimension_value d where (d.customer_id,d.sn,d.dimension_key)=(p_customer,p_sn,r.key)
        and lower(d.value)=lower(r.value))) or (p_sn is null and (f.key='shopping_ingredient' and
        (p_facts->'shopping_list_interest') ? ('item:'||lower(r.value)) or f.key='amazon_asin' and exists(select from public.hommio_product p
        where (p.customer_id,p.channel)=(p_customer,p_channel) and upper(p.asin)=upper(r.value) and (p_facts->'shopping_list_interest') ? ('product:'||p.id)))))))
    as tags_ok from candidates k where k.groups is null
), evaluated as materialized (
 select k.*,g.item,g.ord,case
   when k.starts_at>p_at then 'Scheduled' when k.ends_at<p_at then 'Ended'
   when k.groups is null and not l.box_ok or g.item->>'cardScope'='batches' and not coalesce((g.item->'batchIds') ? p_box::text,false) then 'Batch does not match'
   when k.groups is null and not l.tags_ok or k.groups is not null and
    (p_facts is null or not coalesce(public.hommio_sn_group_match(p_facts,g.item,p_box),false)) then 'Audience conditions do not match'
   end as reason
 from candidates k left join lateral jsonb_array_elements(k.groups) with ordinality g(item,ord) on true
 left join legacy l on l.id=k.id
), heroes as (
 select e.id,e.ord,b.id as block_id,b.sort,b.payload from evaluated e join public.hommio_content_block b
 on (b.customer_id,b.owner_type,b.owner_id,b.block_type)=(p_customer,'campaign',e.id,'hero') where not e.draft and e.reason is null
 union all select e.id,e.ord,e.id,0,p_override->'banner' from evaluated e where e.draft and e.reason is null
), resolved as (
 select e.id as owner,e.name,e.priority,e.item->>'id' as group_id,e.item->>'name' as group_name,e.ord,h.block_id,h.sort,e.reason,e.draft,
   case when e.item is null then h.payload else public.hommio_sn_banner(h.payload,e.item->'experience',e.name) end as payload
 from evaluated e left join heroes h on h.id=e.id and h.ord is not distinct from e.ord
), checked as materialized (
 select r.*,coalesce(r.reason,case when block_id is null then 'Missing Banner'
   when r.draft and not exists(select from public.hommio_campaign_banner_asset a where (a.customer_id,a.channel,a.image_url)=(p_customer,p_channel,r.payload->>'imageUrl')) then 'Choose an approved Banner image'
   when r.payload->>'destinationType'='product' and p.id is null then 'Product unavailable'
   when r.draft and coalesce(r.payload->>'destinationType','') not in ('activity','product') then 'Choose an experience destination'
   when r.draft and r.payload->>'destinationType'='activity' and coalesce(r.payload->>'url','') !~* '^https://[^/?#[:space:]@]+([/?#]|$)' then 'Missing destination' end) as issue,
   case when r.payload->>'destinationType'='product' then jsonb_set(r.payload,'{url}',coalesce(to_jsonb(p.url),'null'::jsonb),true) else r.payload end as banner
 from resolved r left join public.hommio_product p on (p.customer_id,p.channel,p.id::text)=(p_customer,p_channel,r.payload->>'productId')
   and p.status is distinct from 'draft' and p.status is distinct from 'archived' and (p_channel='dtc' or p.url ~* '^https://[^/?#[:space:]@]+([/?#]|$)')
), ranked as materialized (
 select *,row_number() over(order by priority desc,owner,ord,sort,block_id) as position from checked where issue is null
), defaults as (
 select b.payload,b.sort,b.id from public.hommio_channel_content h join public.hommio_content_block b on
 (b.customer_id,b.owner_type,b.owner_id,b.block_type)=(h.customer_id,'default',h.id,'hero')
 where (h.customer_id,h.channel)=(p_customer,p_channel) and not exists(select from ranked)
), products as (
 select p.id,p.title,p.url,p.image_url,p.price,i.position from public.hommio_product_list_item i join public.hommio_product p on p.id=i.product_id
 where (i.customer_id,i.channel)=(p_customer,p_channel) and p.status is distinct from 'archived' and p.status is distinct from 'draft'
)
select jsonb_build_object('brand',p_brand,'channel',p_channel,'sn',p_sn,
 'banners',coalesce((select jsonb_agg(banner order by position) from ranked),(select jsonb_agg(payload order by sort,id) from defaults),'[]'::jsonb),
 'products',coalesce((select jsonb_agg(jsonb_build_object('id',id,'title',title,'url',url,'imageUrl',image_url,'price',price) order by position) from products),'[]'),
 'campaignIds',coalesce((select jsonb_agg(owner order by priority desc,owner) from (select distinct owner,priority from ranked) owners),'[]'),
 'tag',(select tag from public.hommio_tracking where (customer_id,channel)=(p_customer,p_channel)))
 || case when exists(select from evaluated where item is not null and reason is null) then
   jsonb_build_object('bannerCampaignIds',(select jsonb_agg(owner order by position) from ranked)) else '{}'::jsonb end
 || case when p_sn is null then jsonb_build_object('placements',coalesce((select jsonb_agg(entry order by position nulls last,name,ord)
   from (select jsonb_build_object('campaignId',owner,'campaign',name,'groupId',group_id,'audience',group_name,'priority',priority,
     'position',position,'draft',draft) entry,position,name,ord from ranked union all
   select jsonb_build_object('campaignId',owner,'campaign',name,'groupId',group_id,'audience',group_name,'reason',issue,'draft',draft),null,name,ord
     from checked where issue is not null) items),'[]')) else '{}'::jsonb end
$$;

notify pgrst, 'reload schema';
