-- Both entry points supply explicit card facts to the same eligibility, content and ordering query.
create function public.hommio_for_you_scene(p_customer bigint,p_channel text,p_brand text,p_sn text,p_box uuid,p_tier text,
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
   case when r.payload->>'destinationType'='product' then jsonb_set(r.payload,'{url}',to_jsonb(p.url),true) else r.payload end as banner
 from resolved r left join public.hommio_product p on (p.customer_id,p.channel,p.id::text)=(p_customer,p_channel,r.payload->>'productId')
   and p.status is distinct from 'draft' and p.status is distinct from 'archived' and p.url ~* '^https://[^/?#[:space:]@]+([/?#]|$)'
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

create or replace function public.hommio_member_home(p_sn text,p_tier text) returns jsonb language sql stable set search_path='' as $$
 select public.hommio_for_you_scene(c.customer_id,c.channel,c.brand,c.sn,c.box_id,p_tier,
   case when exists(select from public.hommio_campaign k where (k.customer_id,k.channel)=(c.customer_id,c.channel) and k.status='published'
      and k.sn_groups is not null and now() between k.starts_at and k.ends_at)
     and exists(select from public.hommio_sn_registered r where (r.customer_id,r.channel,r.sn)=(c.customer_id,c.channel,c.sn))
     then public.hommio_sn_facts(c.customer_id,c.channel,c.sn) end,now(),null)
 from public.hommio_card_context(p_sn) c
$$;

revoke all on function public.hommio_for_you_scene(bigint,text,text,text,uuid,text,jsonb,timestamptz,jsonb) from public,anon,authenticated;
grant execute on function public.hommio_for_you_scene(bigint,text,text,text,uuid,text,jsonb,timestamptz,jsonb) to service_role;

-- Both views are calculated in one statement snapshot, including current time when no time was specified.
create function public.hommio_profile_preview(p_customer bigint,p_channel text,p_box uuid,p_facts jsonb,
 p_at timestamptz,p_draft jsonb) returns jsonb language plpgsql stable set search_path='' as $$
declare brand text; published jsonb; projected jsonb; d jsonb; issue text; source_id uuid; stable_id uuid;
 dim record; at_time timestamptz:=coalesce(p_at,now());
begin
 select coalesce(nullif(btrim(nickname),''),'Hommio') into strict brand from public.customer where id=p_customer;
 if p_channel not in ('dtc','amazon') or (p_box is not null and not exists(select from public.hommio_box b
   join public.hommio_order_channel o using(customer_id,order_id) where (b.customer_id,o.channel,b.id)=(p_customer,p_channel,p_box))) then
   raise exception 'Choose a batch in this channel.' using errcode='22023'; end if;
 if jsonb_typeof(p_facts) is distinct from 'object' then raise exception 'Invalid profile.' using errcode='22023'; end if;
 if p_facts<>'{}'::jsonb then
   for dim in select a.key,a.value,d.item from jsonb_each(p_facts) a left join
     jsonb_array_elements(public.hommio_sn_catalog(p_customer,p_channel)) d(item) on d.item->>'key'=a.key loop
     if dim.item is null or jsonb_typeof(dim.value)<>'array' or jsonb_array_length(dim.value)=0
       or (not (dim.item->>'multiple')::boolean and jsonb_array_length(dim.value)<>1)
       or exists(select from jsonb_array_elements(dim.value) v where not exists(
         select from jsonb_array_elements(dim.item->'options') o where o->'value'=v))
       then raise exception 'Choose available profile values for this channel.' using errcode='22023'; end if;
   end loop;
 end if;
 published:=public.hommio_for_you_scene(p_customer,p_channel,brand,null,p_box,null,p_facts,at_time,null);
 if p_draft is not null then
   source_id:=(p_draft->>'id')::uuid;
   if source_id is not null then
     select draft_payload into d from public.hommio_campaign where (id,customer_id,channel)=(source_id,p_customer,p_channel);
     if not found then raise exception 'Draft unavailable in this channel.' using errcode='22023'; end if;
   end if;
   d:=coalesce(p_draft->'snapshot',d);
   begin
     if d is null or d='null'::jsonb then raise exception 'This campaign has no saved draft.' using errcode='22023'; end if;
     stable_id:=coalesce(source_id,(d->>'creationKey')::uuid);
     if stable_id is null or (source_id is null and exists(select from public.hommio_campaign where id=stable_id)) then
       raise exception 'Save this Campaign draft to preview it.' using errcode='22023'; end if;
     if coalesce(d->>'name','')='' or (d->>'priority')::integer is null or (d->>'priority')::integer not between 1 and 5
       or coalesce(d->>'startsAt','')='' or coalesce(d->>'endsAt','')='' or (d->>'endsAt')::timestamptz<=(d->>'startsAt')::timestamptz then
       raise exception 'Complete the draft name, priority and schedule.' using errcode='22023'; end if;
     if d->>'audienceMode'='groups' and d->>'audienceVersion'='sn-v1' then
       perform public.hommio_sn_validate_groups(d->'audienceGroups');
       perform public.hommio_sn_validate_scope(p_customer,p_channel,d->'audienceGroups',false);
     elsif d->>'audienceMode'='conditions' then
       if jsonb_typeof(d->'audience') is distinct from 'array' or jsonb_array_length(d->'audience')=0
         or exists(select from jsonb_array_elements(d->'audience') r where coalesce(r->>'kind','') not in ('batch','dimension')) then
         raise exception 'Complete the saved audience conditions.' using errcode='22023'; end if;
     elsif d->>'audienceMode' is distinct from 'all' then
       raise exception 'Choose a registered card audience for this draft.' using errcode='22023';
     end if;
     if coalesce(d->'banner'->>'imageUrl','')='' then raise exception 'Choose a Banner image for this draft.' using errcode='22023'; end if;
     d:=d||jsonb_build_object('id',stable_id,'banner',(d->'banner')||jsonb_build_object('title',d->>'name'));
     if d->>'audienceMode'='all' then d:=d||jsonb_build_object('audience','[]'::jsonb); end if;
     projected:=public.hommio_for_you_scene(p_customer,p_channel,brand,null,p_box,null,p_facts,at_time,d);
   exception when data_exception then issue:=sqlerrm; end;
 end if;
 return jsonb_build_object('published',published,'projected',projected,'draftIssue',issue,'at',at_time);
end $$;

revoke all on function public.hommio_profile_preview(bigint,text,uuid,jsonb,timestamptz,jsonb) from public,anon,authenticated;
grant execute on function public.hommio_profile_preview(bigint,text,uuid,jsonb,timestamptz,jsonb) to service_role;
