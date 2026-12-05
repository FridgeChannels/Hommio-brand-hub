-- Keep legacy ingredient campaigns and include matching DTC audience-group experiences.
create or replace function public.hommio_shopping_recommendations(p_sn text)
returns table(id uuid, title text, url text, "imageUrl" text, price text)
language sql stable set search_path='' as $$
  with ctx as materialized (select * from public.hommio_card_context(p_sn)),
  eligible as (
    select value::uuid as id
    from jsonb_array_elements_text(public.hommio_home(p_sn)->'campaignIds')
  ),
  legacy as (
    select c.customer_id, c.channel, b.payload->>'productId' as product_id, k.priority
    from ctx c
    join public.hommio_campaign k using (customer_id,channel)
    join eligible e on e.id=k.id
    join public.hommio_content_block b
      on b.customer_id=c.customer_id and b.owner_id=k.id
      and b.owner_type='campaign' and b.block_type='hero'
    where b.payload->>'destinationType'='product'
      and exists (
        select 1 from public.hommio_audience_rule r
        join public.hommio_list_item i
          on i.customer_id=c.customer_id and i.sn=c.sn and not i.purchased
          and lower(btrim(i.label))=lower(r.value)
        where r.customer_id=c.customer_id and r.owner_id=k.id and r.owner_type='campaign'
          and r.kind='dimension' and r.dimension_key='shopping_ingredient' and r.operator='eq'
      )
  ),
  grouped_campaigns as materialized (
    select k.id, k.customer_id, k.channel, k.priority, k.sn_groups
    from ctx c join public.hommio_campaign k using (customer_id,channel)
    where c.channel='dtc' and k.sn_groups is not null and k.status='published'
      and now() between k.starts_at and k.ends_at
      and exists (select from public.hommio_content_block b
        where (b.customer_id,b.owner_id,b.owner_type,b.block_type)=(c.customer_id,k.id,'campaign','hero'))
  ),
  facts as materialized (
    select c.box_id, public.hommio_sn_facts(c.customer_id,c.channel,c.sn) as tags
    from ctx c where exists (select from grouped_campaigns)
  ),
  grouped as (
    select k.customer_id, k.channel, g.value->'experience'->>'productId' as product_id, k.priority
    from facts f cross join grouped_campaigns k cross join lateral jsonb_array_elements(k.sn_groups) g
    where g.value->'experience'->>'destinationType'='product'
      and public.hommio_sn_group_match(f.tags,g.value,f.box_id)
      and exists (
        select from jsonb_array_elements(g.value->'filters') c
        where exists (select from jsonb_array_elements(c.value) r
          where r.value->>'filter'='shopping_list_interest' and r.value->>'operator' in ('any','all','contains'))
        and not exists (select from jsonb_array_elements(c.value) r where not public.hommio_sn_matches(f.tags,r.value))
      )
  ),
  destinations as (
    select * from legacy union all select * from grouped
  ),
  candidates as (
    select distinct on (p.id) p.id, p.title, p.url, p.image_url, p.price, d.priority
    from destinations d join public.hommio_product p
      on (p.customer_id,p.channel,p.id::text)=(d.customer_id,d.channel,d.product_id)
    where p.status is distinct from 'draft' and p.status is distinct from 'archived'
    order by p.id,d.priority desc
  )
  select candidates.id, candidates.title, candidates.url, candidates.image_url, candidates.price
  from candidates order by candidates.priority desc,candidates.id limit 12;
$$;

revoke all on function public.hommio_shopping_recommendations(text) from public,anon,authenticated;
grant execute on function public.hommio_shopping_recommendations(text) to service_role;
