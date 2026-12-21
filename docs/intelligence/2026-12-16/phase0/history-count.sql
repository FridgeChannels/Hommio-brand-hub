-- Read-only aggregate across all campaign versions. Only counts leave the server.

  with banner_groups as (
    select b.id, g.rules, g.is_draft
    from public.hommio_campaign b
    cross join lateral (
      select value as rules, true as is_draft from jsonb_array_elements(
        case when jsonb_typeof(b.draft_payload->'audienceGroups') = 'array'
          and b.draft_payload->>'audienceVersion' = 'sn-v1' then b.draft_payload->'audienceGroups' else '[]'::jsonb end)
      union all
      select value, false from jsonb_array_elements(
        case when jsonb_typeof(b.sn_groups) = 'array' then b.sn_groups else '[]'::jsonb end)
    ) g

  ), old_choice as (
select distinct on (b.id,b.rules->>'id') b.id, b.rules->>'id' gid, b.is_draft from banner_groups b
    where b.rules->>'type' = 'custom' and b.rules->>'id' <> '' and btrim(b.rules->>'name') <> ''
      and b.rules->>'cardScope' in ('all', 'batches')
      and jsonb_typeof(b.rules->'batchIds') = 'array'
      and (b.rules->>'cardScope' = 'all' or b.rules->'batchIds' <> '[]'::jsonb)
      and jsonb_typeof(b.rules->'filters') = 'array' and jsonb_typeof(b.rules->'exclusions') = 'array'
      and not jsonb_path_exists(b.rules, '$.filters[*][*] ? (@.filter == "" || @.operator == "" || !exists(@.values[0]))')
      and not jsonb_path_exists(b.rules, '$.exclusions[*][*] ? (@.filter == "" || @.operator == "" || !exists(@.values[0]))')
 order by b.id,b.rules->>'id',b.is_draft desc
), guarded as (
select distinct on (b.id,b.rules->>'id') b.id, b.rules->>'id' gid, b.is_draft from banner_groups b
    where b.rules->>'type' = 'custom' and b.rules->>'id' <> '' and btrim(b.rules->>'name') <> ''
      and b.rules->>'cardScope' in ('all', 'batches')
      and jsonb_typeof(b.rules->'batchIds') = 'array'
      and (b.rules->>'cardScope' = 'all' or b.rules->'batchIds' <> '[]'::jsonb)
      and jsonb_typeof(b.rules->'filters') = 'array' and jsonb_typeof(b.rules->'exclusions') = 'array'
      -- R1 guard starts: use before DISTINCT ON. Structure only. No dictionary or external calls.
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
      -- R1 guard ends.
 order by b.id,b.rules->>'id',b.is_draft desc
)
select now() observed_at,(select count(*) from public.hommio_campaign) campaigns,
 (select count(*) from banner_groups) inputs,
 (select count(*) from old_choice) original_choices,(select count(*) from guarded) guarded_choices,
 count(*) filter(where g.id is null) removed, count(*) filter(where o.is_draft and not g.is_draft) fallback_to_published
 from old_choice o left join guarded g using(id,gid);
