-- Brand Hub, the card feed and bookmark writes share this visibility rule.
create or replace view public.hommio_visible_community_post with (security_invoker = true) as
  select p.id, p.customer_id, p.channel, p.title, p.body, p.author, p.source, p.source_url, p.image_url,
         p.posted_at, p.rating, case when cardinality(p.topics) > 0 then p.topics else item.tags end as topics,
         item.id as product_id, item.title as product_title, item.url as product_url,
         item.image_url as product_image, item.price as product_price
  from public.hommio_community_post p
  join public.hommio_community_setting s on (s.customer_id,s.channel) = (p.customer_id,p.channel) and s.enabled
  join public.hommio_product item on (item.id,item.customer_id,item.channel) = (p.product_id,p.customer_id,p.channel)
  where nullif(btrim(p.body),'') is not null
    and coalesce(p.source_url,'') not like 'https://sample.hommio/%'
    and (p.kind <> 'review' or p.rating in (4,5))
    and ((p.channel = 'dtc' and p.source in ('instagram','x','product_review'))
       or (p.channel = 'amazon' and p.source = 'amazon_review' and p.kind = 'review'));
