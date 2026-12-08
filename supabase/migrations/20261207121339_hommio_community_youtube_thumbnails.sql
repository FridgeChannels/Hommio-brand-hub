-- Use the official static thumbnail for canonical YouTube discovery posts without supplied media.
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
      or (p.channel = 'amazon' and p.source = 'amazon_review' and p.kind = 'review' and item.id is not null)
    );

notify pgrst, 'reload schema';
