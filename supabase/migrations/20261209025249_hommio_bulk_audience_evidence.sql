-- Expand each batch import once, then read evidence for the registered cards as a set.
create function public.hommio_bulk_audience_cards(p_customer bigint,p_channel text,p_include_facts boolean)
returns table(sn text,box_id uuid,tags jsonb) language sql stable set search_path='' as $$
 with imported as materialized (
   select distinct i.box_id,s.sn
   from public.hommio_box b join public.hommio_order_channel o using(customer_id,order_id)
   join public.hommio_card_import i on (i.customer_id,i.box_id)=(b.customer_id,b.id)
   cross join lateral unnest(i.serials) s(sn)
   where (b.customer_id,o.channel)=(p_customer,p_channel)
 ), cards as materialized (
   select c.sn,c.box_id,c.created_at from imported i
   join public.hommio_card c on (c.customer_id,c.box_id,c.sn)=(p_customer,i.box_id,i.sn)
   where c.magnet_id is not null
 ), evidence_cards as materialized (
   select * from cards where p_include_facts
 ), events as materialized (
   select c.sn,e.name,e.occurred_at,e.properties
   from evidence_cards c join public.hommio_event e on (e.customer_id,e.channel,e.sn)=(p_customer,p_channel,c.sn)
   where e.occurred_at between c.created_at and now()
     and coalesce(e.properties->>'sample','false')='false' and coalesce(e.properties->>'demo','false')='false'
     and coalesce(e.properties->>'environment','production')='production'
     and e.name in ('open_card','claim_coupon','recommendation_click','community_product_click','purchase_cta_click','outbound_jump','complete_recipe')
 ), products as materialized (
   select p.id,p.external_id,p.product_type,p.product_types,lower(btrim(p.title)) label,
     count(*) over (partition by lower(btrim(p.title))) matches
   from public.hommio_product p where (p.customer_id,p.channel)=(p_customer,p_channel)
     and p.status is distinct from 'draft' and p.status is distinct from 'archived'
 ), items as materialized (
   select c.sn,lower(btrim(i.label)) label,i.created_at,p.id,p.product_type,p.product_types
   from evidence_cards c join public.hommio_list_item i on (i.customer_id,i.sn)=(p_customer,c.sn)
   left join products p on p.matches=1 and p.label=lower(btrim(i.label))
   where not i.purchased and btrim(i.label)<>'' and i.created_at>=c.created_at
 ), recipes as materialized (
   select rc.recipe_id,rc.audience_meals from public.hommio_recipe_channel rc
   where (rc.customer_id,rc.channel)=(p_customer,p_channel) and rc.enabled
 ), ingredients as (
   select distinct i.sn,i.label,lower(btrim(ri.name)) canonical from items i
   join public.hommio_recipe_ingredient ri on exists (
     select from unnest(array_prepend(ri.name,ri.aliases)) a where lower(btrim(a))=i.label)
   join recipes r using(recipe_id)
 ), stats as (
   select e.sn,count(*) filter(where name='open_card' and occurred_at>=now()-interval '30 days') opens,
     max(occurred_at) filter(where name='open_card') last_open,
     count(*) filter(where name='claim_coupon' and occurred_at>=now()-interval '30 days' and properties ? 'coupon_id') claims
   from events e group by e.sn
 ), intent as (
   select e.sn,sum(case when name in ('purchase_cta_click','outbound_jump') then 2 else 1 end) score
   from events e where e.name in ('purchase_cta_click','recommendation_click','community_product_click','outbound_jump')
     and e.occurred_at>=now()-interval '14 days' and exists(
       select from products p where e.properties->>'product_id' in (p.id::text,p.external_id))
   group by e.sn
 ), reads as materialized (
   select e.sn,r.audience_meals from events e join recipes r on r.recipe_id::text=e.properties->>'recipe_id'
   where e.name='complete_recipe' and e.occurred_at>=now()-interval '30 days'
 ), answers as (
   select distinct on (c.sn,q.audience_key) c.sn,q.audience_key as dimension_key,r.answer from evidence_cards c
   join public.hommio_survey s on (s.customer_id,s.channel)=(p_customer,p_channel)
   join public.hommio_survey_response r on r.survey_id=s.id and r.sn=c.sn
   join public.hommio_survey_question q on (q.id,q.survey_id)=(r.question_id,s.id)
   join public.hommio_sn_dimension d on d.key=q.audience_key and r.answer=any(d.choices)
   where r.created_at between c.created_at and now() and r.answer=any(q.options)
     and q.audience_key in ('household_size','price_preference','price_sensitivity','replenishment_cycle','recipe_interest','subscription_interest')
     and (q.audience_key<>'subscription_interest' or r.answer='Interested')
   order by c.sn,q.audience_key,r.created_at desc,r.id desc
 ), evidence(sn,key,value) as (
   select i.sn,'shopping_list_interest','item:'||i.label from items i
   union all select i.sn,'shopping_list_interest','item:'||min(i.canonical) from ingredients i group by i.sn,i.label having count(*)=1
   union all select i.sn,'shopping_list_interest','product:'||i.id from items i where i.id is not null
   union all select i.sn,'shopping_list_interest','category:'||lower(btrim(t)) from items i
     cross join lateral unnest(array_append(i.product_types,i.product_type)) t where btrim(t)<>''
   union all select i.sn,'purchase_intent',case when i.score>=2 then 'High' else 'Medium' end from intent i
   union all select i.sn,'purchase_intent','Medium' from items i
     where i.id is not null and i.created_at>=now()-interval '14 days' and not exists(select from intent n where n.sn=i.sn)
   union all select s.sn,'coupon_engagement',case when s.claims>=3 then 'High' else 'Medium' end from stats s where p_channel='dtc' and s.claims>0
   union all select e.sn,'active_time',case when extract(hour from e.occurred_at at time zone 'UTC') between 5 and 11 then 'Morning'
     when extract(hour from e.occurred_at at time zone 'UTC') between 12 and 16 then 'Afternoon'
     when extract(hour from e.occurred_at at time zone 'UTC') between 17 and 21 then 'Evening' else 'Night' end from events e
     where e.name='open_card' and e.occurred_at>=now()-interval '30 days'
   union all select s.sn,'engagement_level',case when s.opens=0 then 'Dormant' when s.opens>=8 then 'Highly Active'
     when s.opens>=3 then 'Active' else 'Occasional' end from stats s where s.last_open is not null
   union all select c.sn,'content_interest',v from evidence_cards c
     join public.hommio_community_save s on (s.customer_id,s.sn)=(p_customer,c.sn)
     join public.hommio_visible_community_post p on (p.customer_id,p.channel,p.id)=(p_customer,p_channel,s.post_id)
     cross join lateral unnest(p.topics||case when p.source in ('product_review','amazon_review') then array['Product Reviews'] else '{}'::text[] end) t
     cross join lateral unnest(array['Recipes','Fitness','Product Reviews','Lifestyle']) v
     where s.saved_at between greatest(c.created_at,now()-interval '30 days') and now() and lower(btrim(t))=lower(v)
   union all select r.sn,'content_interest','Recipes' from reads r
   union all select r.sn,'recipe_interest',unnest(r.audience_meals) from reads r
   union all select a.sn,a.dimension_key,a.answer from answers a
 ), grouped as (
   select e.sn,e.key,jsonb_agg(distinct e.value order by e.value) vals from evidence e group by e.sn,e.key
 ), facts as (
   select g.sn,jsonb_object_agg(g.key,g.vals) tags from grouped g group by g.sn
 ), context as (
   select nullif(current_setting('hommio.audience_context',true),'')::jsonb value
 )
 select c.sn,c.box_id,coalesce(f.tags,'{}')||case when p_include_facts and p_channel='dtc'
   and x.value->>'sn'=c.sn and x.value->>'owner'=p_customer::text then x.value->'facts' else '{}'::jsonb end
 from cards c left join facts f using(sn) cross join context x
$$;

revoke all on function public.hommio_bulk_audience_cards(bigint,text,boolean) from public,anon,authenticated;
grant execute on function public.hommio_bulk_audience_cards(bigint,text,boolean) to service_role;

create or replace function public.hommio_card_dimension_catalog(p_customer bigint,p_channel text)
returns jsonb language sql stable set search_path='' as $$
 with facts as materialized (select tags from public.hommio_bulk_audience_cards(p_customer,p_channel,true)),
 observed as (select a.key,v.value,count(*) n from facts cross join lateral jsonb_each(tags) a
   cross join lateral jsonb_array_elements_text(a.value) v(value) group by a.key,v.value),
 catalog_items as (
   select distinct 'item:'||lower(btrim(i.name)) value from public.hommio_recipe_channel rc
   join public.hommio_recipe_ingredient i using(recipe_id) where (rc.customer_id,rc.channel)=(p_customer,p_channel) and rc.enabled
 ), choices as (select d.key,unnest(d.choices) value from public.hommio_sn_dimension d
   union select key,value from observed where key<>'shopping_list_interest' or value not like 'item:%'
   union select 'shopping_list_interest',value from catalog_items
   union select 'shopping_list_interest','product:'||p.id from public.hommio_product p
     where (p.customer_id,p.channel)=(p_customer,p_channel) and coalesce(p.status,'') not in ('archived','draft')
   union select 'shopping_list_interest','category:'||lower(btrim(t)) from public.hommio_product p
     cross join lateral unnest(array_append(p.product_types,p.product_type)) t
     where (p.customer_id,p.channel)=(p_customer,p_channel) and coalesce(p.status,'') not in ('archived','draft') and btrim(t)<>''),
 options as (select c.key,jsonb_agg(jsonb_build_object('value',c.value,'label',case
    when c.key='shopping_list_interest' and c.value like 'product:%' then 'Product · '||coalesce(p.title,c.value)
    when c.key='shopping_list_interest' and c.value like 'category:%' then 'Category · '||substr(c.value,10)
    when c.key='shopping_list_interest' and c.value like 'item:%' then 'List item · '||substr(c.value,6)
    else c.value end,'cards',coalesce(o.n,0)) order by coalesce(array_position(d.choices,c.value),0),c.value) vals
   from choices c join public.hommio_sn_dimension d using(key) left join observed o using(key,value)
   left join public.hommio_product p on c.key='shopping_list_interest' and c.value='product:'||p.id and (p.customer_id,p.channel)=(p_customer,p_channel)
   group by c.key)
 select jsonb_agg(jsonb_build_object('key',d.key,'label',f.label,'source',d.source,'multiple',d.multiple,
   'answerChoices',case when d.key in ('household_size','price_preference','price_sensitivity','replenishment_cycle','recipe_interest') then to_jsonb(d.choices)
     when d.key='subscription_interest' then '["Interested"]'::jsonb end,
   'options',coalesce(o.vals,'[]'::jsonb),'covered',(select count(*) from facts where tags ? d.key)) order by d.position)
 from public.hommio_sn_dimension d join public.hommio_dimension_def f using(key) left join options o using(key)
$$;

create or replace function public.hommio_count_household_groups(p_customer bigint,p_channel text,p_groups jsonb)
returns jsonb language sql stable set search_path='' as $$
 with groups as (select value g,ord from jsonb_array_elements(p_groups) with ordinality x(value,ord)),
 cards as materialized (select * from public.hommio_bulk_audience_cards(p_customer,p_channel,
   exists(select from groups where coalesce(g->'filters','[]')<>'[]' or coalesce(g->'exclusions','[]')<>'[]'))),
 hits as materialized (select c.sn,g.ord from cards c cross join groups g where public.hommio_sn_group_match(c.tags,g.g,c.box_id)),
 report as (select g.ord,jsonb_build_object('id',g.g->>'id','matching',count(h.sn),'final',count(h.sn),'excluded',0) entry
    from groups g left join hits h using(ord) group by g.ord,g.g)
 select jsonb_build_object('allMatches',true,'groups',coalesce((select jsonb_agg(entry order by ord) from report),'[]'),
   'eligible',(select count(*) from cards),'matching',(select count(*) from hits),'unique',(select count(distinct sn) from hits),
   'overlapping',(select count(*) from (select sn from hits group by sn having count(*)>1) s),'lastUpdated',now(),'previewedAt',now())
$$;
