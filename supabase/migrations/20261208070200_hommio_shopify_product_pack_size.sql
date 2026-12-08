alter table public.hommio_product
  add column shopify_pack_size integer
  check (shopify_pack_size is null or (
    shopify_pack_size > 0 and channel = 'dtc'
    and coalesce(external_id ~ '^gid://shopify/Product/[0-9]+$', false)
  ));

create or replace function public.hommio_apply_shopify_catalog_rows(
  p_customer_id bigint, p_shop text, p_run_id uuid, p_connection_updated_at timestamptz, p_products jsonb
) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  checked_at timestamptz := clock_timestamp();
  incoming record;
  previous public.hommio_product%rowtype;
  source_fields jsonb;
  title_value text;
  tags_value text[];
  url_value text;
  pack_size_value integer;
  added_count integer := 0;
  updated_count integer := 0;
  removed_count integer := 0;
begin
  -- Lock the binding before the lease, in the same order as the claim.
  perform 1 from public.customer_shopify_config cfg
    where cfg.customer_id = p_customer_id and lower(cfg.shop_domain) = p_shop and cfg.status = 'active'
      and cfg.updated_at is not distinct from p_connection_updated_at
    for update;
  if not found then return false; end if;

  perform 1 from public.hommio_shopify_catalog_sync sync
    where sync.customer_id = p_customer_id and sync.shop_domain = p_shop
      and sync.run_id = p_run_id and sync.lease_until > checked_at
    for update;
  if not found then return false; end if;

  if jsonb_typeof(p_products) is distinct from 'array' then
    raise exception 'A complete Shopify product array is required.';
  end if;

  for incoming in
    select product.*, item ? 'shopify_pack_size' as pack_size_supplied
    from jsonb_array_elements(p_products) item
    cross join lateral jsonb_to_record(item) as product (
      external_id text, title text, tags text[], url text, handle text, vendor text, product_type text,
      status text, image_url text, price text, shopify_sku text, quikr_details text[], quikr_source text, shopify_pack_size integer
    ) order by product.external_id
  loop
    if incoming.external_id is null or incoming.external_id !~ '^gid://shopify/Product/[0-9]+$'
       or incoming.status is null or incoming.status not in ('active', 'draft') then
      raise exception 'Invalid product in the Shopify catalog snapshot.';
    end if;

    if incoming.status = 'draft' then
      update public.hommio_product
      set status = 'draft', catalog_saved_at = checked_at
      where customer_id = p_customer_id and channel = 'dtc' and external_id = incoming.external_id
        and status is distinct from 'draft';
      if found then removed_count := removed_count + 1; end if;
      continue;
    end if;

    incoming.tags := coalesce(incoming.tags, '{}'::text[]);
    incoming.quikr_details := coalesce(incoming.quikr_details, '{}'::text[]);
    source_fields := jsonb_build_object('title', incoming.title, 'tags', incoming.tags, 'url', incoming.url);
    select * into previous from public.hommio_product
      where customer_id = p_customer_id and channel = 'dtc' and external_id = incoming.external_id
      for update;
    if not found then
      insert into public.hommio_product (
        customer_id, channel, external_id, title, tags, url, handle, vendor, product_type, status,
        image_url, price, shopify_sku, quikr_details, quikr_source, catalog_saved_at, shopify_source_fields, shopify_pack_size
      ) values (
        p_customer_id, 'dtc', incoming.external_id, incoming.title, incoming.tags, incoming.url,
        incoming.handle, incoming.vendor, incoming.product_type, 'active', incoming.image_url,
        incoming.price, incoming.shopify_sku, incoming.quikr_details, incoming.quikr_source, checked_at, source_fields, incoming.shopify_pack_size
      ) on conflict (customer_id, channel, external_id) do nothing;
      if found then
        added_count := added_count + 1;
        continue;
      end if;
      -- A concurrent manual import inserted the row first. Honor its saved values.
      select * into strict previous from public.hommio_product
        where customer_id = p_customer_id and channel = 'dtc' and external_id = incoming.external_id
        for update;
    end if;

    if previous.shopify_source_fields is null then
      title_value := coalesce(nullif(previous.title, ''), incoming.title);
      tags_value := previous.tags;
      url_value := coalesce(previous.url, incoming.url);
    else
      title_value := case when previous.title is distinct from (previous.shopify_source_fields ->> 'title')
        then previous.title else incoming.title end;
      tags_value := case when to_jsonb(previous.tags) is distinct from (previous.shopify_source_fields -> 'tags')
        then previous.tags else incoming.tags end;
      url_value := case when previous.url is distinct from (previous.shopify_source_fields ->> 'url')
        then previous.url else incoming.url end;
    end if;

    pack_size_value := case when incoming.pack_size_supplied then incoming.shopify_pack_size
      else previous.shopify_pack_size end;

    if row(previous.title, previous.tags, previous.url, previous.handle, previous.vendor, previous.product_type,
           previous.status, previous.image_url, previous.price, previous.shopify_sku, previous.quikr_details, previous.quikr_source, previous.shopify_pack_size)
       is distinct from
       row(title_value, tags_value, url_value, incoming.handle, incoming.vendor, incoming.product_type,
           'active'::text, incoming.image_url, incoming.price, incoming.shopify_sku, incoming.quikr_details, incoming.quikr_source, pack_size_value) then
      update public.hommio_product set title = title_value, tags = tags_value, url = url_value,
        handle = incoming.handle, vendor = incoming.vendor, product_type = incoming.product_type,
        status = 'active', image_url = incoming.image_url, price = incoming.price, shopify_sku = incoming.shopify_sku,
        quikr_details = incoming.quikr_details, quikr_source = incoming.quikr_source, shopify_pack_size = pack_size_value,
        catalog_saved_at = checked_at, shopify_source_fields = source_fields
      where id = previous.id;
      if previous.status = 'draft' then
        added_count := added_count + 1;
      else
        updated_count := updated_count + 1;
      end if;
    elsif previous.shopify_source_fields is distinct from source_fields then
      update public.hommio_product set shopify_source_fields = source_fields where id = previous.id;
    end if;
  end loop;

  update public.hommio_shopify_catalog_sync sync
    set run_id = null, lease_until = null, synced_on = (checked_at at time zone 'UTC')::date,
        finished_at = checked_at, added = added_count, updated = updated_count, removed = removed_count
    where sync.customer_id = p_customer_id and sync.shop_domain = p_shop;
  return true;
end;
$$;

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
)
select jsonb_build_object('brand',p_brand,'channel',p_channel,'sn',p_sn,
 'banners',coalesce((select jsonb_agg(banner order by position) from ranked),(select jsonb_agg(payload order by sort,id) from defaults),'[]'::jsonb),
 'products',coalesce((select jsonb_agg(jsonb_build_object('id',id,'title',title,'url',url,'imageUrl',image_url,'price',price,'packSize',pack_size) order by position) from products),'[]'),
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
