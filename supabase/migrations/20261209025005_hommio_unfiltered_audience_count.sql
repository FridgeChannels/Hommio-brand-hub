create or replace function public.hommio_count_household_groups(
  p_customer bigint, p_channel text, p_groups jsonb
)
returns jsonb language sql stable set search_path = '' as $$
  with groups as (
    select value g, ord
    from jsonb_array_elements(p_groups) with ordinality x(value, ord)
  ), requirements as (
    select exists (
      select from groups
      where g->'filters' is distinct from '[]'::jsonb
        or g->'exclusions' is distinct from '[]'::jsonb
    ) as needs_facts
  ), cards as materialized (
    select c.sn, c.box_id,
      case when r.needs_facts then public.hommio_sn_facts(p_customer, p_channel, c.sn)
        else '{}'::jsonb end as tags
    from public.hommio_sn_registered c cross join requirements r
    where (c.customer_id, c.channel) = (p_customer, p_channel)
  ), hits as materialized (
    select c.sn, g.ord
    from cards c cross join groups g
    where public.hommio_sn_group_match(c.tags, g.g, c.box_id)
  ), report as (
    select g.ord, jsonb_build_object(
      'id', g.g->>'id', 'matching', count(h.sn), 'final', count(h.sn), 'excluded', 0
    ) as entry
    from groups g left join hits h using(ord)
    group by g.ord, g.g
  )
  select jsonb_build_object(
    'allMatches', true,
    'groups', coalesce((select jsonb_agg(entry order by ord) from report), '[]'),
    'eligible', (select count(*) from cards),
    'matching', (select count(*) from hits),
    'unique', (select count(distinct sn) from hits),
    'overlapping', (select count(*) from (select sn from hits group by sn having count(*) > 1) s),
    'lastUpdated', now(),
    'previewedAt', now()
  )
$$;
