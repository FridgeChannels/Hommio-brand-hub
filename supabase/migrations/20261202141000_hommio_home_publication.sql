alter table public.hommio_campaign add column priority integer not null default 0;
alter table public.hommio_product add unique(id,customer_id,channel);
create table public.hommio_product_list(
  id uuid primary key default gen_random_uuid(),customer_id bigint not null references public.customer,
  channel text not null check(channel in ('dtc','amazon')),unique(customer_id,channel),unique(id,customer_id,channel)
);
create table public.hommio_product_list_item(
  list_id uuid not null,customer_id bigint not null,channel text not null,position integer not null check(position>=1),product_id uuid not null,
  primary key(list_id,product_id),unique(list_id,position),
  foreign key(list_id,customer_id,channel) references public.hommio_product_list(id,customer_id,channel) on delete cascade,
  foreign key(product_id,customer_id,channel) references public.hommio_product(id,customer_id,channel)
);
create table public.hommio_channel_content(
  id uuid primary key default gen_random_uuid(),customer_id bigint not null references public.customer,
  channel text not null check(channel in ('dtc','amazon')),unique(customer_id,channel)
);
alter table public.hommio_channel_content enable row level security;
alter table public.hommio_product_list enable row level security;
alter table public.hommio_product_list_item enable row level security;
revoke all on public.hommio_product_list, public.hommio_product_list_item, public.hommio_channel_content from public, anon, authenticated;
grant select, insert, update, delete on public.hommio_product_list, public.hommio_product_list_item, public.hommio_channel_content to service_role;
create function public.hommio_publish_products(p_customer bigint,p_channel text,p_products uuid[]) returns void
language plpgsql set search_path='' as $$
declare lid uuid;
begin
  if p_products is null or cardinality(p_products)>100 then raise exception 'Invalid product list'; end if;
  insert into public.hommio_product_list(customer_id,channel) values(p_customer,p_channel)
    on conflict(customer_id,channel) do update set channel=excluded.channel returning id into lid;
  delete from public.hommio_product_list_item where list_id=lid;
  insert into public.hommio_product_list_item(list_id,customer_id,channel,position,product_id)
    select lid,p_customer,p_channel,ord,p from unnest(p_products) with ordinality as items(p,ord);
end $$;
create function public.hommio_home(p_sn text) returns jsonb language sql stable set search_path='' as $$
with ctx as (select * from public.hommio_card_context(p_sn)),
eligible as (
 select k.* from ctx c join public.hommio_campaign k using(customer_id,channel)
 where k.status='published' and now() between k.starts_at and k.ends_at
 and (not exists(select from public.hommio_audience_rule r where r.customer_id=c.customer_id and r.owner_type='campaign' and r.owner_id=k.id and r.kind='batch')
 or exists(select from public.hommio_audience_rule r where r.customer_id=c.customer_id and r.owner_type='campaign' and r.owner_id=k.id and r.kind='batch' and r.box_id=c.box_id))
 and not exists(select from public.hommio_audience_rule r where r.customer_id=c.customer_id and r.owner_type='campaign' and r.owner_id=k.id and r.kind='dimension' and not exists(
 select from public.hommio_dimension_value d join public.hommio_dimension_def f on f.key=d.dimension_key
 where d.customer_id=c.customer_id and d.sn=c.sn and d.dimension_key=r.dimension_key and lower(d.value)=lower(r.value)
 and f.filterable and f.requires='always' and c.channel=any(f.channels) and r.operator='eq' and f.key='shopping_ingredient'))),
banners as (
 select b.payload,b.id,b.sort,k.priority,k.id as owner from eligible k join public.hommio_content_block b on b.customer_id=k.customer_id and b.owner_type='campaign' and b.owner_id=k.id and b.block_type='hero'
 union all
 select b.payload,b.id,b.sort,0,h.id from ctx c join public.hommio_channel_content h using(customer_id,channel)
 join public.hommio_content_block b on b.customer_id=c.customer_id and b.owner_type='default' and b.owner_id=h.id and b.block_type='hero' where not exists(select from eligible)),
products as (
 select p.id,p.title,p.url,p.image_url,p.price,i.position from ctx c join public.hommio_product_list_item i using(customer_id,channel)
 join public.hommio_product p on p.id=i.product_id where p.status is distinct from 'archived' and p.status is distinct from 'draft')
select jsonb_build_object('brand',c.brand,'channel',c.channel,'sn',c.sn,
 'banners',coalesce((select jsonb_agg(payload order by priority desc,owner,sort,id) from banners),'[]'::jsonb),
 'products',coalesce((select jsonb_agg(jsonb_build_object('id',id,'title',title,'url',url,'imageUrl',image_url,'price',price) order by position) from products),'[]'::jsonb),
 'campaignIds',coalesce((select jsonb_agg(id) from eligible),'[]'::jsonb),
 'tag',(select tag from public.hommio_tracking t where (t.customer_id,t.channel)=(c.customer_id,c.channel)))
 from ctx c
$$;
revoke all on function public.hommio_home(text),public.hommio_publish_products(bigint,text,uuid[]) from public,anon,authenticated;
grant execute on function public.hommio_home(text),public.hommio_publish_products(bigint,text,uuid[]) to service_role;
