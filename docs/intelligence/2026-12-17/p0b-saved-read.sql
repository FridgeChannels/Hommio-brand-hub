create or replace function public.hommio_banner_saved_audiences(p_customer bigint, p_channel text)
returns jsonb language sql stable set search_path = '' as $$
  with banner_groups as (
    select b.id, case when g.is_draft then coalesce(b.draft_payload->>'name',b.name) else b.name end as name,
      b.updated_at, g.rules, g.is_draft
    from public.hommio_campaign b
    cross join lateral (
      select value as rules, true as is_draft from jsonb_array_elements(
        case when jsonb_typeof(b.draft_payload->'audienceGroups') = 'array'
          and b.draft_payload->>'audienceVersion' = 'sn-v1' then b.draft_payload->'audienceGroups' else '[]'::jsonb end)
      union all
      select value, false from jsonb_array_elements(
        case when jsonb_typeof(b.sn_groups) = 'array' then b.sn_groups else '[]'::jsonb end)
    ) g
    where (b.customer_id, b.channel) = (p_customer, p_channel)
  ), history as (
    select distinct on (b.id,b.rules->>'id') b.id::text || '/' || (b.rules->>'id') as id,
      b.rules->>'name' as name,
      jsonb_build_object('cardScope', b.rules->'cardScope', 'batchIds', b.rules->'batchIds',
        'filters', b.rules->'filters', 'exclusions', b.rules->'exclusions') as rules,
      b.updated_at, 'banner'::text as source, b.id as banner_id, b.name as banner_name
    from banner_groups b
    where b.rules->>'type' = 'custom' and b.rules->>'id' <> '' and btrim(b.rules->>'name') <> ''
      and b.rules->>'cardScope' in ('all', 'batches')
      and jsonb_typeof(b.rules->'batchIds') = 'array'
      and (b.rules->>'cardScope' = 'all' or b.rules->'batchIds' <> '[]'::jsonb)
      and jsonb_typeof(b.rules->'filters') = 'array' and jsonb_typeof(b.rules->'exclusions') = 'array'
      and jsonb_typeof(b.rules->'name')='string' and length(btrim(b.rules->>'name')) between 1 and 100
      and b.rules->>'id' ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
      and (b.rules->>'cardScope'<>'all' or b.rules->'batchIds'='[]'::jsonb)
      and not exists (
        select from (values (b.rules->'filters'),(b.rules->'exclusions')) as parts(arr)
        where case when jsonb_typeof(arr) is distinct from 'array' then true else
          jsonb_array_length(arr)>8 or exists (
            select from jsonb_array_elements(arr) q(clause)
            where case when jsonb_typeof(clause) is distinct from 'array' then true else
              jsonb_array_length(clause) not between 1 and 15 or exists (
                select from jsonb_array_elements(clause) z(rule)
                where jsonb_typeof(rule->'filter') is distinct from 'string'
                  or nullif(btrim(rule->>'filter'),'') is null
                  or jsonb_typeof(rule->'operator') is distinct from 'string'
                  or nullif(btrim(rule->>'operator'),'') is null
                  or case when jsonb_typeof(rule->'values') is distinct from 'array' then true else
                    jsonb_array_length(rule->'values') not between 1 and 20 or exists (
                      select from jsonb_array_elements(rule->'values') a(v)
                      where jsonb_typeof(v) is distinct from 'string' or length(btrim(v#>>'{}')) not between 1 and 260)
                  end)
            end)
        end)
      and not exists (select from jsonb_array_elements(case when jsonb_typeof(b.rules->'batchIds')='array'
        then b.rules->'batchIds' else '[]'::jsonb end) x(v)
        where jsonb_typeof(v)<>'string' or (v#>>'{}') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$')
    order by b.id,b.rules->>'id',b.is_draft desc
  ), choices as (
    select s.id::text as id, s.name, s.rules, s.updated_at,
      'saved'::text as source, null::uuid as banner_id, null::text as banner_name
    from public.hommio_saved_audience s where (s.customer_id, s.channel) = (p_customer, p_channel)
    union all select * from history
  )
  select coalesce(jsonb_agg(jsonb_build_object('id',id,'name',name,'rules',rules,
    'updatedAt',updated_at,'source',source,'bannerId',banner_id,'bannerName',banner_name)
    order by updated_at desc nulls last,id), '[]'::jsonb) from choices
$$;

