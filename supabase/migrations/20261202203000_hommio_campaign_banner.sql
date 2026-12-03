-- Campaign publication has one hero. Default channel content is independent.
create unique index hommio_one_campaign_hero
  on public.hommio_content_block(customer_id,owner_id)
  where owner_type='campaign' and block_type='hero';

insert into public.hommio_dimension_def(key,label,channels,grain,filterable,requires)
  values ('amazon_asin','Amazon ASIN',array['amazon'],'sn',true,'always')
  on conflict (key) do nothing;

create or replace function public.hommio_publish_campaign(p_customer bigint,p_id uuid,p_channel text,p_name text,
 p_start timestamptz,p_end timestamptz,p_priority integer,p_rules jsonb,p_blocks jsonb) returns uuid
language plpgsql set search_path='' as $$
declare cid uuid; rule jsonb; block jsonb; position integer:=0;
  hero jsonb; target_product uuid;
begin
 if p_start>p_end or jsonb_array_length(p_rules)=0 then raise exception 'Invalid publication';end if;
 if (select count(*) from jsonb_array_elements(p_blocks) where value->>'block_type'='hero') <> 1 then
   raise exception 'Campaign needs exactly one banner';
 end if;
 select value->'payload' into hero from jsonb_array_elements(p_blocks) where value->>'block_type'='hero';
 if hero->>'destinationType'='product' then
   target_product := (hero->>'productId')::uuid;
   if nullif(hero->>'url','') is not null or not exists (
     select from public.hommio_product p
     where (p.id,p.customer_id,p.channel)=(target_product,p_customer,p_channel)
       and p.status is distinct from 'draft' and p.status is distinct from 'archived'
       and p.url ~* '^https://[^/?#[:space:]@]+([/?#]|$)'
   ) then raise exception 'Choose one available product from this channel'; end if;
 elsif hero->>'destinationType'='activity' then
   if nullif(hero->>'productId','') is not null or
      coalesce(hero->>'url','') !~* '^https://[^/?#[:space:]@]+([/?#]|$)' then
     raise exception 'Enter one public HTTPS activity destination';
   end if;
 elsif hero ? 'destinationType' then
   raise exception 'Choose a product or an activity page as the banner destination';
 end if;
 if p_id is null then
   insert into public.hommio_campaign(customer_id,channel,name,starts_at,ends_at,status,priority)
     values(p_customer,p_channel,p_name,p_start,p_end,'published',p_priority) returning id into cid;
 else
   update public.hommio_campaign set name=p_name,starts_at=p_start,ends_at=p_end,status='published',priority=p_priority
   where (id,customer_id,channel)=(p_id,p_customer,p_channel) returning id into cid;
   if cid is null then raise exception 'Unknown campaign';end if;
 end if;
 delete from public.hommio_audience_rule where (customer_id,owner_type,owner_id)=(p_customer,'campaign',cid);
 delete from public.hommio_content_block where (customer_id,owner_type,owner_id)=(p_customer,'campaign',cid);
 for rule in select value from jsonb_array_elements(p_rules) loop
   if rule->>'kind'='batch' and not exists(select from public.hommio_box b join public.hommio_order_channel k using(customer_id,order_id)
     where b.id=(rule->>'boxId')::uuid and b.customer_id=p_customer and k.channel=p_channel) then raise exception 'Box outside selected channel';end if;
   if rule->>'dimensionKey'='amazon_asin' and
      (p_channel<>'amazon' or coalesce(rule->>'value','') !~* '^[a-z0-9]{10}$') then
     raise exception 'Enter a valid Amazon ASIN';
   end if;
   insert into public.hommio_audience_rule(customer_id,owner_type,owner_id,kind,box_id,dimension_key,value)
     values(p_customer,'campaign',cid,rule->>'kind',(rule->>'boxId')::uuid,rule->>'dimensionKey',rule->>'value');
 end loop;
 for block in select value from jsonb_array_elements(p_blocks) loop
   insert into public.hommio_content_block(customer_id,owner_type,owner_id,block_type,payload,sort)
     values(p_customer,'campaign',cid,block->>'block_type',block->'payload',position);
   position:=position+1;
 end loop;
 return cid;
end $$;

create or replace function public.hommio_home(p_sn text) returns jsonb language sql stable set search_path='' as $$
with ctx as (select * from public.hommio_card_context(p_sn)),
eligible as (
 select k.* from ctx c join public.hommio_campaign k using(customer_id,channel)
 where k.status='published' and now() between k.starts_at and k.ends_at
 and (not exists(select from public.hommio_audience_rule r where r.customer_id=c.customer_id and r.owner_type='campaign' and r.owner_id=k.id and r.kind='batch')
 or exists(select from public.hommio_audience_rule r where r.customer_id=c.customer_id and r.owner_type='campaign' and r.owner_id=k.id and r.kind='batch' and r.box_id=c.box_id))
 and not exists(select from public.hommio_audience_rule r where r.customer_id=c.customer_id and r.owner_type='campaign' and r.owner_id=k.id and r.kind='dimension' and not exists(
 select from public.hommio_dimension_value d join public.hommio_dimension_def f on f.key=d.dimension_key
 where d.customer_id=c.customer_id and d.sn=c.sn and d.dimension_key=r.dimension_key and lower(d.value)=lower(r.value)
 and f.filterable and f.requires='always' and c.channel=any(f.channels) and r.operator='eq' and f.key in ('shopping_ingredient','amazon_asin')))),
campaign_banners as (
 select case when b.payload->>'destinationType'='product'
             then jsonb_set(b.payload,'{url}',to_jsonb(p.url),true)
             else b.payload end as payload,
        b.id,b.sort,k.priority,k.id as owner
 from eligible k
 join public.hommio_content_block b on b.customer_id=k.customer_id and b.owner_type='campaign'
   and b.owner_id=k.id and b.block_type='hero'
 left join public.hommio_product p on b.payload->>'destinationType'='product'
   and (p.id,p.customer_id,p.channel)=(case when b.payload->>'productId' ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
        then (b.payload->>'productId')::uuid end,k.customer_id,k.channel)
   and p.status is distinct from 'draft' and p.status is distinct from 'archived'
   and p.url ~* '^https://[^/?#[:space:]@]+([/?#]|$)'
 where b.payload->>'destinationType' is distinct from 'product' or p.id is not null
),
banners as (
 select * from campaign_banners
 union all
 select b.payload,b.id,b.sort,0,h.id from ctx c join public.hommio_channel_content h using(customer_id,channel)
 join public.hommio_content_block b on b.customer_id=c.customer_id and b.owner_type='default'
   and b.owner_id=h.id and b.block_type='hero' where not exists(select from campaign_banners)
),
products as (
 select p.id,p.title,p.url,p.image_url,p.price,i.position from ctx c join public.hommio_product_list_item i using(customer_id,channel)
 join public.hommio_product p on p.id=i.product_id where p.status is distinct from 'archived' and p.status is distinct from 'draft')
select jsonb_build_object('brand',c.brand,'channel',c.channel,'sn',c.sn,
 'banners',coalesce((select jsonb_agg(payload order by priority desc,owner,sort,id) from banners),'[]'::jsonb),
 'products',coalesce((select jsonb_agg(jsonb_build_object('id',id,'title',title,'url',url,'imageUrl',image_url,'price',price) order by position) from products),'[]'::jsonb),
 'campaignIds',coalesce((select jsonb_agg(owner order by priority desc,owner) from campaign_banners),'[]'::jsonb),
 'tag',(select tag from public.hommio_tracking t where (t.customer_id,t.channel)=(c.customer_id,c.channel)))
 from ctx c
$$;
