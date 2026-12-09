create table public.hommio_dtc_collection_settings (
  customer_id bigint primary key references public.customer(id) on delete cascade,
  shop_domain text not null check (shop_domain ~ '^[a-z0-9][a-z0-9-]*[.]myshopify[.]com$'),
  enabled boolean not null default true,
  groups jsonb not null check (jsonb_typeof(groups) = 'array' and jsonb_array_length(groups) <= 20),
  revision uuid not null default gen_random_uuid()
);
alter table public.hommio_dtc_collection_settings enable row level security;
revoke all on table public.hommio_dtc_collection_settings from public, anon, authenticated;
grant select, insert, update on table public.hommio_dtc_collection_settings to service_role;

create function public.hommio_read_dtc_collection_settings(p_customer bigint)
returns jsonb language sql stable set search_path = '' as $$
  select public.hommio_read_dtc_featured(p_customer) || jsonb_build_object(
    'source', case when coalesce(s.enabled, false) then 'collections' else 'rule' end,
    'revision', s.revision,
    'collections', coalesce((
      select jsonb_agg(entry - 'productIds' order by ord)
      from jsonb_array_elements(s.groups) with ordinality chosen(entry, ord)
    ), '[]'::jsonb)
  )
  from (values (p_customer)) brand(id)
  left join public.customer_shopify_config shop on shop.customer_id = brand.id and shop.status = 'active'
  left join public.hommio_dtc_collection_settings s on s.customer_id = brand.id and s.shop_domain = lower(shop.shop_domain);
$$;

create function public.hommio_save_dtc_collections(
  p_customer bigint, p_shop text, p_connection_updated_at timestamptz, p_groups jsonb, p_revision uuid
) returns jsonb language plpgsql set search_path = '' as $$
declare
  current_revision uuid;
begin
  perform 1 from public.customer_shopify_config shop
    where shop.customer_id = p_customer and lower(shop.shop_domain) = p_shop and shop.status = 'active'
      and shop.updated_at is not distinct from p_connection_updated_at
    for update;
  if not found then raise exception 'The Shopify connection changed.' using errcode = '40001'; end if;

  select revision into current_revision from public.hommio_dtc_collection_settings
    where customer_id = p_customer and shop_domain = p_shop;
  if current_revision is distinct from p_revision then
    raise exception 'The collection settings changed.' using errcode = '40001';
  end if;

  insert into public.hommio_dtc_collection_settings(customer_id, shop_domain, enabled, groups)
    values(p_customer, p_shop, true, p_groups)
    on conflict(customer_id) do update set shop_domain = excluded.shop_domain, enabled = true,
      groups = excluded.groups, revision = gen_random_uuid();
  -- Keep the ordinary list available when all selected groups are empty, disabled or unavailable.
  perform public.hommio_save_dtc_featured_rule(p_customer, 'recommended');
  return public.hommio_read_dtc_collection_settings(p_customer);
end;
$$;

create function public.hommio_save_dtc_legacy_source(p_customer bigint, p_rule text, p_revision uuid)
returns jsonb language plpgsql set search_path = '' as $$
declare
  active_shop text;
  current_revision uuid;
begin
  select lower(shop.shop_domain) into active_shop from public.customer_shopify_config shop
    where shop.customer_id = p_customer and shop.status = 'active' for update;
  select s.revision into current_revision from public.hommio_dtc_collection_settings s
    where s.customer_id = p_customer and s.shop_domain = active_shop;
  if current_revision is distinct from p_revision then
    raise exception 'The collection settings changed.' using errcode = '40001';
  end if;
  perform public.hommio_save_dtc_featured_rule(p_customer, p_rule);
  if current_revision is not null then
    update public.hommio_dtc_collection_settings set enabled = false, revision = gen_random_uuid()
      where customer_id = p_customer;
  end if;
  return public.hommio_read_dtc_collection_settings(p_customer);
end;
$$;

create function public.hommio_read_for_you_collection_groups(p_customer bigint)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_agg(jsonb_build_object(
    'id', g.entry->>'id', 'title', coalesce(g.entry->>'label', g.entry->>'title'), 'products', members.products
  ) order by g.position)
  from public.hommio_dtc_collection_settings s
  join public.customer_shopify_config shop on shop.customer_id = s.customer_id and shop.status = 'active'
    and lower(shop.shop_domain) = s.shop_domain
  cross join lateral jsonb_array_elements(s.groups) with ordinality g(entry, position)
  cross join lateral (
    select jsonb_agg(jsonb_build_object(
      'id', p.id, 'title', p.title, 'price', p.price, 'imageUrl', p.image_url, 'url', p.url, 'packSize', p.shopify_pack_size
    ) order by member.position) as products
    from jsonb_array_elements_text(g.entry->'productIds') with ordinality member(gid, position)
    join public.hommio_product p on p.external_id = member.gid and p.customer_id = s.customer_id and p.channel = 'dtc'
      and starts_with(p.quikr_source, 'https://' || s.shop_domain || '/')
      and p.status is distinct from 'draft' and p.status is distinct from 'archived' and p.status is distinct from 'unlisted'
  ) members
  where s.customer_id = p_customer and s.enabled and g.entry->'enabled' = 'true'::jsonb
    and g.entry->>'title' is not null and members.products is not null;
$$;

create function public.hommio_apply_shopify_catalog_and_collections(
  p_customer_id bigint, p_shop text, p_run_id uuid, p_connection_updated_at timestamptz, p_products jsonb,
  p_collections jsonb, p_collections_revision uuid
) returns boolean language plpgsql set search_path = '' as $$
begin
  if not public.hommio_apply_shopify_catalog_sync(p_customer_id, p_shop, p_run_id, p_connection_updated_at, p_products) then
    return false;
  end if;
  if p_collections is not null then
    update public.hommio_dtc_collection_settings s set groups = (
      select jsonb_agg(
        case when fresh.entry is null then chosen.entry else chosen.entry || jsonb_build_object(
          'title', fresh.entry->'title', 'productIds', fresh.entry->'productIds'
        ) end order by chosen.position
      )
      from jsonb_array_elements(s.groups) with ordinality chosen(entry, position)
      left join jsonb_array_elements(p_collections) fresh(entry) on fresh.entry->>'id' = chosen.entry->>'id'
    )
    where customer_id = p_customer_id and shop_domain = p_shop and revision = p_collections_revision;
  end if;
  return true;
end;
$$;

revoke all on function public.hommio_read_dtc_collection_settings(bigint),
  public.hommio_save_dtc_collections(bigint,text,timestamptz,jsonb,uuid),
  public.hommio_save_dtc_legacy_source(bigint,text,uuid), public.hommio_read_for_you_collection_groups(bigint),
  public.hommio_apply_shopify_catalog_and_collections(bigint,text,uuid,timestamptz,jsonb,jsonb,uuid)
  from public, anon, authenticated;
grant execute on function public.hommio_read_dtc_collection_settings(bigint),
  public.hommio_save_dtc_collections(bigint,text,timestamptz,jsonb,uuid),
  public.hommio_save_dtc_legacy_source(bigint,text,uuid), public.hommio_read_for_you_collection_groups(bigint),
  public.hommio_apply_shopify_catalog_and_collections(bigint,text,uuid,timestamptz,jsonb,jsonb,uuid)
  to service_role;

-- Use the same snapshot for previews, registered cards and personalized cards.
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
 'products',coalesce((select jsonb_agg(jsonb_build_object('id',id,'title',title,'url',url,'imageUrl',image_url,'price',price,'packSize',pack_size) order by position) from products),'[]'),
 'campaignIds',coalesce((select jsonb_agg(owner order by priority desc,owner) from (select distinct owner,priority from ranked) owners),'[]'),
 'tag',(select tag from public.hommio_tracking where (customer_id,channel)=(p_customer,p_channel)))
 || coalesce((select jsonb_build_object('productGroups', groups) from collection_groups where groups is not null), '{}'::jsonb)
 || case when exists(select from evaluated where item is not null and reason is null) then
   jsonb_build_object('bannerCampaignIds',(select jsonb_agg(owner order by position) from ranked)) else '{}'::jsonb end
 || case when p_sn is null then jsonb_build_object('placements',coalesce((select jsonb_agg(entry order by position nulls last,name,ord)
   from (select jsonb_build_object('campaignId',owner,'campaign',name,'groupId',group_id,'audience',group_name,'priority',priority,
     'position',position,'draft',draft) entry,position,name,ord from ranked union all
   select jsonb_build_object('campaignId',owner,'campaign',name,'groupId',group_id,'audience',group_name,'reason',issue,'draft',draft),null,name,ord
     from checked where issue is not null) items),'[]')) else '{}'::jsonb end
$$;

notify pgrst, 'reload schema';
