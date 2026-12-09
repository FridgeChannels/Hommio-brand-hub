create function public.hommio_choose_dtc_collection(
  p_customer bigint, p_collection text, p_revision uuid,
  p_snapshot jsonb default null, p_shop text default null, p_connection_updated_at timestamptz default null
) returns jsonb language plpgsql set search_path = '' as $$
declare
  active_shop text;
  binding_updated_at timestamptz;
  saved public.hommio_dtc_collection_settings%rowtype;
  selected jsonb;
  remaining jsonb;
begin
  if p_collection is null or p_collection !~ '^gid://shopify/Collection/[0-9]+$' then
    raise exception 'Choose one Shopify collection.' using errcode = '22023';
  end if;
  select lower(shop.shop_domain), shop.updated_at into active_shop, binding_updated_at
    from public.customer_shopify_config shop
    where shop.customer_id = p_customer and shop.status = 'active' for update;
  if not found then raise exception 'Connect Shopify to choose a collection.' using errcode = '22023'; end if;
  if p_snapshot is not null and (p_shop is distinct from active_shop or
      p_connection_updated_at is distinct from binding_updated_at) then
    raise exception 'The Shopify connection changed.' using errcode = '40001';
  end if;

  select * into saved from public.hommio_dtc_collection_settings s
    where s.customer_id = p_customer and s.shop_domain = active_shop;
  if saved.revision is distinct from p_revision then
    raise exception 'The collection selection changed.' using errcode = '40001';
  end if;

  if p_snapshot is null then
    select entry into selected from jsonb_array_elements(saved.groups) items(entry)
      where entry->>'id' = p_collection and entry->>'title' is not null;
    if not found then raise exception 'Read this collection from Shopify first.' using errcode = 'P0002'; end if;
  else
    if p_snapshot->>'id' is distinct from p_collection or nullif(btrim(p_snapshot->>'title'), '') is null
        or jsonb_typeof(p_snapshot->'productIds') is distinct from 'array' then
      raise exception 'Shopify collection snapshot is invalid.' using errcode = '22023';
    end if;
    selected := p_snapshot;
  end if;

  select coalesce(jsonb_agg(entry || '{"enabled":false}'::jsonb order by position), '[]'::jsonb) into remaining
    from (select entry, position from jsonb_array_elements(saved.groups) with ordinality items(entry, position)
      where entry->>'id' <> p_collection order by position limit 19) others;
  return public.hommio_save_dtc_collections(p_customer, active_shop, binding_updated_at,
    jsonb_build_array((selected - 'label') || '{"enabled":true}'::jsonb) || remaining, p_revision);
end;
$$;

create or replace function public.hommio_read_for_you_collection_groups(p_customer bigint)
returns jsonb language sql stable set search_path = '' as $$
  with selected as materialized (
    select s.customer_id, s.shop_domain, entry
    from public.hommio_dtc_collection_settings s
    join public.customer_shopify_config shop on shop.customer_id = s.customer_id and shop.status = 'active'
      and lower(shop.shop_domain) = s.shop_domain
    cross join lateral jsonb_array_elements(s.groups) with ordinality groups(entry, position)
    where s.customer_id = p_customer and s.enabled and entry->'enabled' = 'true'::jsonb
    order by groups.position limit 1
  )
  select jsonb_build_array(jsonb_build_object('id', s.entry->>'id', 'title', s.entry->>'title', 'products', members.products))
  from selected s
  cross join lateral (
    select jsonb_agg(jsonb_build_object(
      'id', p.id, 'title', p.title, 'price', p.price, 'imageUrl', p.image_url, 'url', p.url, 'packSize', p.shopify_pack_size
    ) order by member.position) as products
    from jsonb_array_elements_text(s.entry->'productIds') with ordinality member(gid, position)
    join public.hommio_product p on p.external_id = member.gid and p.customer_id = s.customer_id and p.channel = 'dtc'
      and starts_with(p.quikr_source, 'https://' || s.shop_domain || '/')
      and p.status is distinct from 'draft' and p.status is distinct from 'archived' and p.status is distinct from 'unlisted'
  ) members
  where s.entry->>'title' is not null and members.products is not null;
$$;

revoke all on function public.hommio_choose_dtc_collection(bigint,text,uuid,jsonb,text,timestamptz)
  from public, anon, authenticated;
grant execute on function public.hommio_choose_dtc_collection(bigint,text,uuid,jsonb,text,timestamptz)
  to service_role;

create or replace function public.hommio_for_you_scene(p_customer bigint,p_channel text,p_brand text,p_sn text,p_box uuid,p_tier text,
 p_facts jsonb,p_at timestamptz,p_override jsonb) returns jsonb language sql stable set search_path='' as $$
with shopify_store as (
 select 'https://' || lower(shop_domain) || '/' as source_prefix
 from public.customer_shopify_config
 where customer_id=p_customer and status='active' and p_channel='dtc'
), candidates as materialized (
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
   case when r.payload->>'destinationType'='product' then r.payload || jsonb_build_object('url',p.url) ||
     case when p.shopify_pack_size is not null and exists (
       select from shopify_store shop where starts_with(p.quikr_source,shop.source_prefix)
     ) then jsonb_build_object('detailCaption','Box of ' || p.shopify_pack_size)
       else '{}'::jsonb end
     else r.payload end as banner
 from resolved r left join public.hommio_product p on (p.customer_id,p.channel,p.id::text)=(p_customer,p_channel,r.payload->>'productId')
   and p.status is distinct from 'draft' and p.status is distinct from 'archived' and (p_channel='dtc' or p.url ~* '^https://[^/?#[:space:]@]+([/?#]|$)')
), ranked as materialized (
 select *,row_number() over(order by priority desc,owner,ord,sort,block_id) as position from checked where issue is null
), defaults as (
 select b.payload,b.sort,b.id from public.hommio_channel_content h join public.hommio_content_block b on
 (b.customer_id,b.owner_type,b.owner_id,b.block_type)=(h.customer_id,'default',h.id,'hero')
 where (h.customer_id,h.channel)=(p_customer,p_channel) and not exists(select from ranked)
), products as (
 select p.id,p.title,p.url,p.image_url,p.price,i.position,
   case when p.shopify_pack_size is not null and exists (
     select from shopify_store shop where starts_with(p.quikr_source,shop.source_prefix)
   ) then p.shopify_pack_size end as pack_size
 from public.hommio_product_list_item i join public.hommio_product p
   on (p.id,p.customer_id,p.channel)=(i.product_id,i.customer_id,i.channel)
 where (i.customer_id,i.channel)=(p_customer,p_channel) and p.status is distinct from 'archived' and p.status is distinct from 'draft'
), collection_groups as materialized (
 select public.hommio_read_for_you_collection_groups(p_customer) as groups where p_channel = 'dtc'
)
select jsonb_build_object('brand',p_brand,'channel',p_channel,'sn',p_sn,
 'banners',coalesce((select jsonb_agg(banner order by position) from ranked),(select jsonb_agg(payload order by sort,id) from defaults),'[]'::jsonb),
 'products',coalesce((select groups #> '{0,products}' from collection_groups),(select jsonb_agg(jsonb_build_object('id',id,'title',title,'url',url,'imageUrl',image_url,'price',price,'packSize',pack_size) order by position) from products),'[]'),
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
