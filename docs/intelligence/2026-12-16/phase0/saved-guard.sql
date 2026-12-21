-- R1 read paths only. Two SELECT bodies from ../candidate-saved.sql, with CTEs and ctx parameters.
-- No writes. Frozen synthetic groups. Some internally malformed drafts are deliberately present.
with ctx(brand,channel) as (values(1::bigint,'dtc'),(2,'dtc'),(1,'amazon'),(3,'dtc')),
base as (select '{"type":"custom","id":"00000000-0000-4000-8000-000000000101","name":"Published","experience":{"productId":"hidden"},"cardScope":"all","batchIds":[],"filters":[[{"filter":"flavor_preference","operator":"any","values":["Lemon"]}]],"exclusions":[]}'::jsonb g),
examples(n,brand,channel,patch) as (values
 (1,1,'dtc','{"name":"Valid draft"}'::jsonb),
 (2,1,'dtc','{"name":"Blank rule","filters":[[{"filter":"","operator":"","values":[]}]]}'),
 (3,1,'dtc','{"name":"Empty clause","filters":[[]]}'),
 (4,1,'dtc','{"name":"No key","filters":[[{"operator":"any","values":["Lemon"]}]]}'),
 (5,1,'dtc','{"name":"No batches","cardScope":"batches","batchIds":[]}'),
 (6,1,'dtc','{"name":"Blank value","filters":[[{"filter":"flavor_preference","operator":"any","values":[" "]}]]}'),
 (7,1,'dtc','{"name":"No operator","filters":[[{"filter":"flavor_preference","values":["Lemon"]}]]}'),
 (10,1,'dtc','{"name":"Scalar clause","filters":[1]}'),
 (11,1,'dtc','{"name":"Scalar values","filters":[[{"filter":"flavor_preference","operator":"any","values":"Lemon"}]]}'),
 (12,1,'dtc','{"name":"Empty exclusion","exclusions":[[]]}'),
 (13,1,'dtc','{"name":"Explicit JSON null","filters":[[{"filter":"flavor_preference","operator":"any","values":[null]}]]}'),
 (8,2,'dtc','{"name":"Other tenant"}'),(9,1,'amazon','{"name":"Other channel"}')),
campaigns(id,customer_id,channel,name,updated_at,sn_groups,draft_payload) as (
 select ('00000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,brand::bigint,channel,'B'||n,timestamptz '2026-12-01 00:00+00',
 jsonb_build_array(g),jsonb_build_object('audienceVersion','sn-v1','audienceGroups',jsonb_build_array(g||patch))
 from base cross join examples),
templates(id,customer_id,channel,name,rules,updated_at) as (values
 ('00000000-0000-4000-8000-000000000011'::uuid,1::bigint,'dtc','Legacy','{}'::jsonb,timestamptz '2026-12-02 00:00+00'),
 ('00000000-0000-4000-8000-000000000012',1,'dtc','Scoped','{"cardScope":"all","batchIds":[],"filters":[],"exclusions":[]}',timestamptz '2026-12-03 00:00+00'),
 ('00000000-0000-4000-8000-000000000013',2,'dtc','Other saved','{}',timestamptz '2026-12-04 00:00+00')),
results as (select ctx.*,(

  with banner_groups as (
    select b.id, case when g.is_draft then coalesce(b.draft_payload->>'name',b.name) else b.name end as name,
      b.updated_at, g.rules, g.is_draft
    from campaigns b
    cross join lateral (
      select value as rules, true as is_draft from jsonb_array_elements(
        case when jsonb_typeof(b.draft_payload->'audienceGroups') = 'array'
          and b.draft_payload->>'audienceVersion' = 'sn-v1' then b.draft_payload->'audienceGroups' else '[]'::jsonb end)
      union all
      select value, false from jsonb_array_elements(
        case when jsonb_typeof(b.sn_groups) = 'array' then b.sn_groups else '[]'::jsonb end)
    ) g
    where (b.customer_id, b.channel) = (ctx.brand, ctx.channel)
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
  ), choices as (
    select s.id::text as id, s.name, s.rules, s.updated_at,
      'saved'::text as source, null::uuid as banner_id, null::text as banner_name
    from templates s where (s.customer_id, s.channel) = (ctx.brand, ctx.channel)
    union all select * from history
  )
  select coalesce(jsonb_agg(jsonb_build_object('id',id,'name',name,'rules',rules,
    'updatedAt',updated_at,'source',source,'bannerId',banner_id,'bannerName',banner_name)
    order by updated_at desc nulls last,id), '[]'::jsonb) from choices

) choices,(

  select coalesce(jsonb_agg(to_jsonb(s)-'customer_id'-'channel' order by s.updated_at desc,s.id),'[]')
  from templates s where (s.customer_id,s.channel)=(ctx.brand,ctx.channel)
    and not (s.rules ? 'cardScope')

) old from ctx),
entries as (select brand,channel,e->>'bannerName' bn,e->>'name' label,e->'rules' rules,e->>'source' src from results cross join lateral jsonb_array_elements(choices) e),
checks(test,expected,actual) as (
 select 'B'||i,case i when 1 then 'Valid draft' else 'Published' end,(select string_agg(label,',') from entries where brand=1 and channel='dtc' and bn='B'||i)
 from generate_series(1,13) i where i not in (8,9)
 union all select 'no creative','0',count(*)::text from entries where rules ? 'experience'
 union all select 'scoped template','Scoped',(select label from entries where brand=1 and channel='dtc' and src='saved' and rules ? 'cardScope')
 union all select 'legacy only','Legacy',(select string_agg(e->>'name',',') from results cross join lateral jsonb_array_elements(old) e where brand=1 and channel='dtc')
 union all select 'other brand','Other saved,Other tenant',string_agg(label,',' order by label) from entries where brand=2
 union all select 'amazon','Other channel',string_agg(label,',') from entries where channel='amazon'
 union all select 'empty tenant','[]',choices::text from results where brand=3
 union all select 'no foreign choices','13',count(*)::text from entries where brand=1 and channel='dtc')
select *,actual is not distinct from expected as ok from checks order by test;
