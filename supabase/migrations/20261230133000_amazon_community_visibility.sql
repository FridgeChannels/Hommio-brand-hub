-- Preserve the existing card view and its dependencies. Only the admin library includes hidden reviews.
alter table public.hommio_community_post add column if not exists amazon_hidden boolean not null default false;

create or replace view public.hommio_amazon_review_library with (security_invoker = true) as
  select p.id, p.customer_id, p.channel, p.title, p.body, p.author, p.source, p.source_url,
         p.image_url, p.posted_at, p.rating,
         case when cardinality(p.topics) > 0 then p.topics else coalesce(item.tags, '{}'::text[]) end as topics,
         item.id as product_id, item.title as product_title, item.url as product_url,
         item.image_url as product_image, item.price as product_price, p.author_display_name, p.author_avatar_url,
         p.amazon_hidden
  from public.hommio_community_post p
  join public.hommio_community_setting s on (s.customer_id,s.channel) = (p.customer_id,p.channel) and s.enabled
  join public.hommio_product item on (item.id,item.customer_id,item.channel) = (p.product_id,p.customer_id,p.channel)
  where p.channel = 'amazon' and p.source = 'amazon_review' and p.kind = 'review'
    and p.rating in (4,5) and nullif(btrim(p.body),'') is not null
    and coalesce(p.source_url,'') not like 'https://sample.hommio/%';

revoke all on public.hommio_amazon_review_library from public, anon, authenticated;
grant select on public.hommio_amazon_review_library to service_role;

create or replace view public.hommio_visible_community_post with (security_invoker = true) as
  select p.id, p.customer_id, p.channel, p.title, p.body, p.author, p.source, p.source_url,
         case when p.channel = 'dtc' and p.source = 'youtube' and p.discovery_run_id is not null
                    and nullif(btrim(p.image_url), '') is null
              then 'https://i.ytimg.com/vi/' ||
                   substring(p.source_url from '^https://www[.]youtube[.]com/watch[?]v=([A-Za-z0-9_-]{11})$') || '/mqdefault.jpg'
              else p.image_url end as image_url,
         p.posted_at, p.rating,
         case when cardinality(p.topics) > 0 then p.topics else coalesce(item.tags, '{}'::text[]) end as topics,
         item.id as product_id, item.title as product_title, item.url as product_url,
         item.image_url as product_image, item.price as product_price, p.author_display_name, p.author_avatar_url
  from public.hommio_community_post p
  join public.hommio_community_setting s on (s.customer_id,s.channel) = (p.customer_id,p.channel) and s.enabled
  left join public.hommio_product item on (item.id,item.customer_id,item.channel) = (p.product_id,p.customer_id,p.channel)
  where nullif(btrim(p.body),'') is not null
    and coalesce(p.source_url,'') not like 'https://sample.hommio/%'
    and (p.kind <> 'review' or p.rating in (4,5))
    and (
      (p.channel = 'dtc' and p.discovery_run_id is null
          and p.source in ('instagram','x','product_review') and item.id is not null)
      or (p.channel = 'dtc' and p.source in ('instagram','tiktok','youtube','x','facebook','reddit')
          and p.kind = 'post' and p.discovery_run_id is not null and p.published_at is not null
          and (p.product_id is null or item.id is not null))
      or (p.channel = 'amazon' and p.source = 'amazon_review' and p.kind = 'review' and item.id is not null and not p.amazon_hidden)
    );

create or replace function public.hommio_set_amazon_review_hidden(p_customer bigint, p_post uuid, p_hidden boolean)
returns boolean language plpgsql security invoker set search_path = '' as $$
begin
  perform 1 from public.hommio_community_setting
    where customer_id=p_customer and channel='amazon' and enabled for share;
  if not found or p_hidden is null then return false; end if;
  update public.hommio_community_post p set amazon_hidden=p_hidden
   where p.id=p_post and p.customer_id=p_customer and p.channel='amazon'
     and exists (select 1 from public.hommio_amazon_review_library a where a.id=p.id and a.customer_id=p_customer);
  return found;
end;
$$;
revoke all on function public.hommio_set_amazon_review_hidden(bigint,uuid,boolean) from public, anon, authenticated;
grant execute on function public.hommio_set_amazon_review_hidden(bigint,uuid,boolean) to service_role;
notify pgrst, 'reload schema';
