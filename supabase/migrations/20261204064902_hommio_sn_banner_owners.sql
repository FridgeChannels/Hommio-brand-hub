create or replace function public.hommio_member_home(p_sn text,p_tier text) returns jsonb language sql stable set search_path='' as $$
with ctx as (select * from public.hommio_card_context(p_sn)),
eligible as (
 select k.*,null::jsonb experience,0::bigint group_position from ctx c join public.hommio_campaign k using(customer_id,channel)
 where k.sn_groups is null and k.status='published' and now() between k.starts_at and k.ends_at
 and (not exists(select from public.hommio_audience_rule r where r.customer_id=c.customer_id and r.owner_type='campaign' and r.owner_id=k.id and r.kind='batch')
 or exists(select from public.hommio_audience_rule r where r.customer_id=c.customer_id and r.owner_type='campaign' and r.owner_id=k.id and r.kind='batch' and r.box_id=c.box_id))
 and not exists(select from public.hommio_audience_rule r where r.customer_id=c.customer_id and r.owner_type='campaign' and r.owner_id=k.id and r.kind='dimension'
 and not coalesce(r.dimension_key='membership_tier' and r.operator='eq' and lower(r.value)=lower(p_tier),false)
 and not exists(
 select from public.hommio_dimension_value d join public.hommio_dimension_def f on f.key=d.dimension_key
 where d.customer_id=c.customer_id and d.sn=c.sn and d.dimension_key=r.dimension_key and lower(d.value)=lower(r.value)
 and f.filterable and f.requires='always' and c.channel=any(f.channels) and r.operator='eq' and f.key in ('shopping_ingredient','amazon_asin')))
 union all
 select k.*,m.experience,m.group_position from ctx c cross join lateral public.hommio_sn_memberships(c.customer_id,c.channel,c.sn) m
 join public.hommio_campaign k on k.id=m.campaign_id
),
campaign_banners as (
 select case when resolved.payload->>'destinationType'='product'
             then jsonb_set(resolved.payload,'{url}',to_jsonb(p.url),true)
             else resolved.payload end as payload,
        b.id,b.sort,k.group_position,k.priority,k.id as owner
 from eligible k
 join public.hommio_content_block b on b.customer_id=k.customer_id and b.owner_type='campaign'
   and b.owner_id=k.id and b.block_type='hero'
 cross join lateral (select case when k.experience is null then b.payload else public.hommio_sn_banner(b.payload,k.experience,k.name) end payload) resolved
 left join public.hommio_product p on resolved.payload->>'destinationType'='product'
   and (p.id,p.customer_id,p.channel)=(case when resolved.payload->>'productId' ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
        then (resolved.payload->>'productId')::uuid end,k.customer_id,k.channel)
   and p.status is distinct from 'draft' and p.status is distinct from 'archived'
   and p.url ~* '^https://[^/?#[:space:]@]+([/?#]|$)'
 where resolved.payload->>'destinationType' is distinct from 'product' or p.id is not null
),
banners as (
 select * from campaign_banners
 union all
 select b.payload,b.id,b.sort,0,0,h.id from ctx c join public.hommio_channel_content h using(customer_id,channel)
 join public.hommio_content_block b on b.customer_id=c.customer_id and b.owner_type='default'
   and b.owner_id=h.id and b.block_type='hero' where not exists(select from campaign_banners)
),
products as (
 select p.id,p.title,p.url,p.image_url,p.price,i.position from ctx c join public.hommio_product_list_item i using(customer_id,channel)
 join public.hommio_product p on p.id=i.product_id where p.status is distinct from 'archived' and p.status is distinct from 'draft')
select jsonb_build_object('brand',c.brand,'channel',c.channel,'sn',c.sn,
 'banners',coalesce((select jsonb_agg(payload order by priority desc,owner,group_position,sort,id) from banners),'[]'::jsonb),
 'products',coalesce((select jsonb_agg(jsonb_build_object('id',id,'title',title,'url',url,'imageUrl',image_url,'price',price) order by position) from products),'[]'::jsonb),
 'campaignIds',coalesce((select jsonb_agg(owner order by priority desc,owner) from (select distinct owner,priority from campaign_banners) distinct_campaigns),'[]'::jsonb),
 'tag',(select tag from public.hommio_tracking t where (t.customer_id,t.channel)=(c.customer_id,c.channel)))
 || case when exists(select from eligible where experience is not null)
    then jsonb_build_object('bannerCampaignIds',(select jsonb_agg(owner order by priority desc,owner,group_position,sort,id) from campaign_banners))
    else '{}'::jsonb end
 from ctx c
$$;

-- Preserve the published rules when saving drafts and retire them only on explicit republication.
alter function public.hommio_change_campaign(bigint,text,text,uuid,integer,jsonb) rename to hommio_change_campaign_config;
create function public.hommio_change_campaign(p_customer bigint,p_channel text,p_action text,p_id uuid,p_revision integer,p_data jsonb)
returns jsonb language plpgsql set search_path='' as $$
declare result jsonb;
begin
 result:=public.hommio_change_campaign_config(p_customer,p_channel,p_action,p_id,p_revision,p_data);
 if p_action='publish' and p_id is not null then
   update public.hommio_campaign set sn_groups=null,sn_publish_summary=null
   where (customer_id,channel,id)=(p_customer,p_channel,p_id) and sn_groups is not null returning revision into p_revision;
   if found then result:=result||jsonb_build_object('revision',p_revision);end if;
 end if;
 return result;
end $$;
revoke all on function public.hommio_change_campaign(bigint,text,text,uuid,integer,jsonb) from public,anon,authenticated;
grant execute on function public.hommio_change_campaign(bigint,text,text,uuid,integer,jsonb) to service_role;
