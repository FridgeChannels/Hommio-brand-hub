-- Reuse the published product banner for campaigns that match a current list item.
create function public.hommio_shopping_recommendations(p_sn text)
returns table(id uuid, title text, url text, "imageUrl" text, price text)
language sql stable set search_path='' as $$
  with ctx as (select * from public.hommio_card_context(p_sn)),
  eligible as (
    select value::uuid as id
    from jsonb_array_elements_text(public.hommio_home(p_sn)->'campaignIds')
  ),
  candidates as (
    select distinct on (p.id) p.id, p.title, p.url, p.image_url, p.price, k.priority
    from ctx c
    join public.hommio_campaign k using(customer_id,channel)
    join eligible e on e.id=k.id
    join public.hommio_content_block b
      on b.customer_id=c.customer_id and b.owner_id=k.id
      and b.owner_type='campaign' and b.block_type='hero'
    join public.hommio_product p
      on p.customer_id=c.customer_id and p.channel=c.channel and p.id::text=b.payload->>'productId'
    where b.payload->>'destinationType'='product'
      and p.status is distinct from 'draft' and p.status is distinct from 'archived'
      and exists (
        select 1 from public.hommio_audience_rule r
        join public.hommio_list_item i
          on i.customer_id=c.customer_id and i.sn=c.sn and not i.purchased
          and lower(btrim(i.label))=lower(r.value)
        where r.customer_id=c.customer_id and r.owner_id=k.id and r.owner_type='campaign'
          and r.kind='dimension' and r.dimension_key='shopping_ingredient' and r.operator='eq'
      )
    order by p.id,k.priority desc
  )
  select candidates.id,candidates.title,candidates.url,candidates.image_url,candidates.price
  from candidates order by candidates.priority desc,candidates.id limit 12;
$$;

revoke all on function public.hommio_shopping_recommendations(text) from public,anon,authenticated;
grant execute on function public.hommio_shopping_recommendations(text) to service_role;
