-- Only public catalog information belongs in these lines. Keep origin for auditing.
alter table public.hommio_product
  add column if not exists quikr_details text[] not null default '{}',
  add column if not exists quikr_source text;

-- Generate from current publications on demand. No second index or refresh job.
create or replace function public.hommio_quikr_guide(p_customer bigint, p_channel text)
returns jsonb language sql stable security invoker set search_path='' as $$
  with entries as (
    select 'product:' || p.id as id, 'product' as source, p.title, p.url,
      array_remove(array[p.product_type, p.brand, p.vendor, p.asin] || p.product_types ||
                   p.classifications || p.tags || p.quikr_details, null) as details
    from public.hommio_product p
    where p.customer_id=p_customer and p.channel=p_channel
      and lower(coalesce(p.status,'')) not in ('draft','archived')
    union all
    select 'campaign:' || c.id, 'campaign', c.name, '',
      array(select distinct v from public.hommio_content_block b
        cross join lateral unnest(array[b.payload->>'title',b.payload->>'detail',b.payload->>'detailCaption']) v
        where b.customer_id=c.customer_id and b.owner_type='campaign' and b.owner_id=c.id
          and b.block_type='hero' and v is not null order by v)
    from public.hommio_campaign c
    where c.customer_id=p_customer and c.channel=p_channel and c.status='published'
      and now() between c.starts_at and c.ends_at
    union all
    select case when l.shortcut is null then 'link:' || l.id else 'shortcut:' || l.shortcut end,
      'link',l.title,l.url,array[l.purpose]
    from public.hommio_quikr_link l
    where l.customer_id=p_customer and l.channel=p_channel and l.url is not null
  )
  select coalesce(jsonb_agg(to_jsonb(e) order by e.source,e.title,e.id),'[]'::jsonb) from entries e
$$;
revoke all on function public.hommio_quikr_guide(bigint,text) from public,anon,authenticated;
grant execute on function public.hommio_quikr_guide(bigint,text) to service_role;
notify pgrst, 'reload schema';
