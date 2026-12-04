-- Authoritative list for custom targeting. Fixed options remain selectable before evidence arrives.
create table public.hommio_sn_dimension (
  key text primary key references public.hommio_dimension_def(key),
  position smallint not null unique,
  choices text[], multiple boolean not null, source text not null
);
insert into public.hommio_dimension_def(key,label,channels,grain,filterable)
select key,label,array['dtc','amazon'],'sn',true from (values
 ('shopping_list_interest','Shopping List Interest'),('purchase_intent','Purchase Intent'),
 ('replenishment_cycle','Replenishment Cycle'),('purchase_history','Purchase History'),
 ('subscription_interest','Subscription Interest'),('price_preference','Price Preference'),
 ('price_sensitivity','Price Sensitivity'),('coupon_engagement','Coupon Engagement'),
 ('household_size','Household Size'),('active_time','Tap Time Preference'),
 ('engagement_level','Engagement Level'),('content_interest','Content Interest'),('recipe_interest','Recipe Interest')
) d(key,label);
insert into public.hommio_sn_dimension values
 ('shopping_list_interest',1,null,true,'Current shopping list. Product and category require a unique catalog match.'),
 ('purchase_intent',2,array['High','Medium','Low'],false,'Product clicks and current catalog items over 14 days. Low requires explicit evidence.'),
 ('replenishment_cycle',3,array['Weekly','Biweekly','Monthly'],false,'Requires a mapped survey answer or verified replenishment history.'),
 ('purchase_history',4,array['First-time Buyer','Repeat Buyer','No Verified Purchase'],false,'Requires verified merchant orders for the signed-in customer.'),
 ('subscription_interest',5,array['Interested','Active Subscriber','Not Subscribed'],false,'Interested requires a mapped survey. Subscription status requires the signed-in merchant account.'),
 ('price_preference',6,array['Budget','Mid-range','Premium'],false,'Requires a mapped survey answer or verified price-band evidence.'),
 ('price_sensitivity',7,array['High','Medium','Low'],false,'Requires a mapped survey answer or measured discount response.'),
 ('coupon_engagement',8,array['High','Medium','Low'],false,'Successful DTC claims over 30 days. Low requires evidence of a coupon opportunity.'),
 ('household_size',9,array['1','2','3–4','5+'],false,'Requires a household-size survey with mapped answers.'),
 ('active_time',10,array['Morning','Afternoon','Evening','Night'],true,'Observed card-open periods over 30 days, in UTC. Includes direct page opens.'),
 ('engagement_level',11,array['Highly Active','Active','Occasional','Dormant'],false,'Registered card opens over 30 days and the most recent open.'),
 ('content_interest',12,array['Recipes','Fitness','Product Reviews','Lifestyle'],true,'Saved posts with matching topics, reviews, and completed recipe reads over 30 days.'),
 ('recipe_interest',13,array['Breakfast','Lunch','Dinner','Dessert','Meal Prep'],true,'Requires a classified recipe with a completed read, or a mapped survey answer.');
alter table public.hommio_sn_dimension enable row level security;

-- Profile answers are explicit per question. Existing text cannot acquire a meaning from its wording alone.
alter table public.hommio_survey_question add column audience_key text references public.hommio_sn_dimension(key)
  check (audience_key in ('household_size','price_preference','price_sensitivity','replenishment_cycle','recipe_interest','subscription_interest'));
alter table public.hommio_recipe_channel add column audience_meals text[] not null default '{}'
  check (audience_meals <@ array['Breakfast','Lunch','Dinner','Dessert','Meal Prep']::text[]);
revoke all on public.hommio_sn_dimension from public,anon,authenticated;
grant select on public.hommio_sn_dimension to service_role;


create view public.hommio_sn_registered with (security_invoker=true) as
  select c.customer_id,o.channel,c.sn,c.created_at
  from public.hommio_card c join public.hommio_box b on (b.customer_id,b.id)=(c.customer_id,c.box_id)
  join public.hommio_order_channel o on (o.customer_id,o.order_id)=(b.customer_id,b.order_id)
  where c.magnet_id is not null and exists(select from public.hommio_card_import i
    where (i.customer_id,i.box_id)=(c.customer_id,c.box_id) and c.sn=any(i.serials));
revoke all on public.hommio_sn_registered from public,anon,authenticated;
grant select on public.hommio_sn_registered to service_role;

create function public.hommio_sn_facts(p_customer bigint,p_channel text,p_sn text)
returns jsonb language sql stable set search_path='' as $$
 with card as materialized (
   select * from public.hommio_sn_registered where (customer_id,channel,sn)=(p_customer,p_channel,p_sn)
 ), events as materialized (
   select e.name,e.occurred_at,e.properties
   from card c join public.hommio_event e using(customer_id,channel,sn)
   where e.occurred_at between c.created_at and now()
     and coalesce(e.properties->>'sample','false')='false' and coalesce(e.properties->>'demo','false')='false'
     and coalesce(e.properties->>'environment','production')='production'
     and e.name in ('open_card','claim_coupon','recommendation_click','community_product_click','purchase_cta_click','outbound_jump','complete_recipe')
 ), items as materialized (
   select lower(btrim(i.label)) label,i.created_at,p.id,p.product_type,p.product_types
   from card c join public.hommio_list_item i using(customer_id,sn)
   left join lateral (
     select candidates.* from (
       select p.id,p.product_type,p.product_types,count(*) over() matches
       from public.hommio_product p where (p.customer_id,p.channel)=(c.customer_id,c.channel)
         and p.status is distinct from 'draft' and p.status is distinct from 'archived'
         and lower(btrim(p.title))=lower(btrim(i.label))
     ) candidates where matches=1
   ) p on true
   where not i.purchased and btrim(i.label)<>'' and i.created_at>=c.created_at
 ), ingredients as (
   select distinct i.label,lower(btrim(ri.name)) canonical from items i join public.hommio_recipe_channel rc
     on (rc.customer_id,rc.channel)=(p_customer,p_channel) and rc.enabled
   join public.hommio_recipe_ingredient ri on ri.recipe_id=rc.recipe_id and exists (
     select from unnest(array_prepend(ri.name,ri.aliases)) alias where lower(btrim(alias))=i.label)
 ), stats as (
   select count(*) filter(where name='open_card' and occurred_at>=now()-interval '30 days') opens,
     max(occurred_at) filter(where name='open_card') last_open,
     count(*) filter(where name='claim_coupon' and occurred_at>=now()-interval '30 days' and properties ? 'coupon_id') claims
   from events
 ), intent as (
   select sum(case when name in ('purchase_cta_click','outbound_jump') then 2 else 1 end) score
   from events e where e.name in ('purchase_cta_click','recommendation_click','community_product_click','outbound_jump')
     and e.occurred_at>=now()-interval '14 days' and exists(select from public.hommio_product p
       where (p.customer_id,p.channel)=(p_customer,p_channel) and e.properties->>'product_id' in (p.id::text,p.external_id)
       and p.status is distinct from 'draft' and p.status is distinct from 'archived')
 ), reads as materialized (
   select rc.audience_meals from events e join public.hommio_recipe_channel rc
     on (rc.customer_id,rc.channel,rc.recipe_id::text)=(p_customer,p_channel,e.properties->>'recipe_id') and rc.enabled
   where e.name='complete_recipe' and e.occurred_at>=now()-interval '30 days'
 ), answers as (
   select distinct on (q.audience_key) q.audience_key as dimension_key,r.answer from card c
   join public.hommio_survey s using(customer_id,channel)
   join public.hommio_survey_response r on r.survey_id=s.id and r.sn=c.sn
   join public.hommio_survey_question q on (q.id,q.survey_id)=(r.question_id,s.id)
   join public.hommio_sn_dimension d on d.key=q.audience_key and r.answer=any(d.choices)
   where r.created_at between c.created_at and now() and r.answer=any(q.options)
     and q.audience_key in ('household_size','price_preference','price_sensitivity','replenishment_cycle','recipe_interest','subscription_interest')
     and (q.audience_key<>'subscription_interest' or r.answer='Interested')
   order by q.audience_key,r.created_at desc,r.id desc
 ), evidence(key,value) as (
   select 'shopping_list_interest','item:'||label from items
   union all select 'shopping_list_interest','item:'||min(canonical) from ingredients group by label having count(*)=1
   union all select 'shopping_list_interest','product:'||id from items where id is not null
   union all select 'shopping_list_interest','category:'||lower(btrim(t)) from items
     cross join lateral unnest(array_append(product_types,product_type)) t where btrim(t)<>''
   union all select 'purchase_intent',case when score>=2 then 'High' else 'Medium' end from intent
     where score>0 or exists(select from items where id is not null and created_at>=now()-interval '14 days')
   union all select 'coupon_engagement',case when claims>=3 then 'High' else 'Medium' end from stats where p_channel='dtc' and claims>0
   union all select 'active_time',case when extract(hour from occurred_at at time zone 'UTC') between 5 and 11 then 'Morning'
     when extract(hour from occurred_at at time zone 'UTC') between 12 and 16 then 'Afternoon'
     when extract(hour from occurred_at at time zone 'UTC') between 17 and 21 then 'Evening' else 'Night' end from events
     where name='open_card' and occurred_at>=now()-interval '30 days'
   union all select 'engagement_level',case when opens=0 then 'Dormant' when opens>=8 then 'Highly Active'
     when opens>=3 then 'Active' else 'Occasional' end from stats where last_open is not null
   union all select 'content_interest',v from card c join public.hommio_community_save s using(customer_id,sn)
     join public.hommio_visible_community_post p on (c.customer_id,c.channel,s.post_id)=(p.customer_id,p.channel,p.id)
     cross join lateral unnest(p.topics||case when p.source in ('product_review','amazon_review') then array['Product Reviews'] else '{}'::text[] end) t
     cross join lateral unnest(array['Recipes','Fitness','Product Reviews','Lifestyle']) v
     where s.saved_at between greatest(c.created_at,now()-interval '30 days') and now() and lower(btrim(t))=lower(v)
   union all select 'content_interest','Recipes' from reads
   union all select 'recipe_interest',unnest(audience_meals) from reads
   union all select dimension_key,answer from answers
 )
 select coalesce(jsonb_object_agg(key,vals),'{}') from
   (select key,jsonb_agg(distinct value order by value) vals from evidence group by key) t
$$;

create function public.hommio_sn_catalog(p_customer bigint,p_channel text)
returns jsonb language sql stable set search_path='' as $$
 with facts as materialized (select public.hommio_sn_facts(p_customer,p_channel,c.sn) tags from public.hommio_sn_registered c
   where (c.customer_id,c.channel)=(p_customer,p_channel)),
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

create function public.hommio_sn_matches(p_facts jsonb,p_rule jsonb) returns boolean
language sql immutable set search_path='' as $$
 select coalesce(jsonb_typeof(actual)='array' and jsonb_array_length(actual)>0
   and cardinality(wanted)>0 and case p_rule->>'operator'
     when 'is' then actual ?| wanted when 'any' then actual ?| wanted when 'contains' then actual ?| wanted
     when 'is_not' then not actual ?| wanted when 'none' then not actual ?| wanted when 'not_contains' then not actual ?| wanted
     when 'all' then actual ?& wanted else false end,false)
 from (select p_facts->(p_rule->>'filter') actual,array(select jsonb_array_elements_text(p_rule->'values')) wanted) s
$$;
create function public.hommio_sn_group_match(p_facts jsonb,p_group jsonb) returns boolean
language sql immutable set search_path='' as $$
 select p_group->>'type'='custom' and exists(select from jsonb_array_elements(p_group->'filters') c
   where jsonb_array_length(c)>0 and not exists(select from jsonb_array_elements(c) r where not public.hommio_sn_matches(p_facts,r)))
   and not exists(select from jsonb_array_elements(p_group->'exclusions') c where jsonb_array_length(c)>0
     and not exists(select from jsonb_array_elements(c) r where not public.hommio_sn_matches(p_facts,r)))
   and not exists(select from jsonb_array_elements(p_group->'exclusions') c cross join lateral jsonb_array_elements(c) r
     where not p_facts ? (r->>'filter'))
$$;
create function public.hommio_sn_count_groups(p_customer bigint,p_channel text,p_groups jsonb)
returns jsonb language sql stable set search_path='' as $$
 with groups as (select value g,ord from jsonb_array_elements(p_groups) with ordinality x(value,ord)),
 cards as materialized (select c.sn,public.hommio_sn_facts(p_customer,p_channel,c.sn) tags from public.hommio_sn_registered c
    where (c.customer_id,c.channel)=(p_customer,p_channel)),
 hits as materialized (select c.sn,g.ord from cards c cross join groups g where public.hommio_sn_group_match(c.tags,g.g)),
 report as (select g.ord,jsonb_build_object('id',g.g->>'id','matching',count(h.sn),'final',count(h.sn),'excluded',0) entry
    from groups g left join hits h using(ord) group by g.ord,g.g)
 select jsonb_build_object('allMatches',true,'groups',coalesce((select jsonb_agg(entry order by ord) from report),'[]'),
   'eligible',(select count(*) from cards),'matching',(select count(*) from hits),'unique',(select count(distinct sn) from hits),
   'overlapping',(select count(*) from (select sn from hits group by sn having count(*)>1) s),'lastUpdated',now(),'previewedAt',now())
$$;

alter table public.hommio_audience_rule add column sn_filter jsonb;
alter table public.hommio_campaign add column sn_groups jsonb, add column sn_publish_summary jsonb;
-- A closed legacy rule also protects clients which only understand the old audience format.
insert into public.hommio_dimension_def(key,label,channels,grain,filterable)
values('sn_group_gate','Registered card audience',array['dtc','amazon'],'sn',false);

create function public.hommio_sn_validate_groups(p_groups jsonb) returns void
language plpgsql stable set search_path='' as $$
declare g jsonb; clause jsonb; r jsonb; d public.hommio_sn_dimension; op text;
begin
 if jsonb_typeof(p_groups) is distinct from 'array' or jsonb_array_length(p_groups) not between 1 and 20 then
   raise exception 'Choose one to twenty audiences.' using errcode='22023'; end if;
 for g in select value from jsonb_array_elements(p_groups) loop
   if g->>'type' is distinct from 'custom' or coalesce(g->>'id','') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
     or length(btrim(coalesce(g->>'name',''))) not between 1 and 100 or jsonb_typeof(g->'filters') is distinct from 'array'
     or jsonb_array_length(g->'filters') not between 1 and 8
     or jsonb_typeof(g->'exclusions') is distinct from 'array' or jsonb_array_length(g->'exclusions')>8 then
     raise exception 'Complete each named audience.' using errcode='22023'; end if;
   for clause in select value from jsonb_array_elements((g->'filters')||(g->'exclusions')) loop
     if jsonb_typeof(clause) is distinct from 'array' or jsonb_array_length(clause) not between 1 and 12 then
       raise exception 'Complete every filter.' using errcode='22023'; end if;
     for r in select value from jsonb_array_elements(clause) loop
       select * into d from public.hommio_sn_dimension where key=r->>'filter';
       op:=r->>'operator';
       if not found or op is null or (d.multiple and op not in ('any','all','none','contains','not_contains'))
         or (not d.multiple and op not in ('is','is_not'))
         or jsonb_typeof(r->'values') is distinct from 'array' or jsonb_array_length(r->'values') not between 1 and 20
         or (op in ('is','is_not','contains','not_contains') and jsonb_array_length(r->'values')<>1)
         or exists(select from jsonb_array_elements(r->'values') x where jsonb_typeof(x)<>'string'
           or length(btrim(x#>>'{}')) not between 1 and 260
           or (d.choices is not null and not (x#>>'{}')=any(d.choices))
           or (d.key='shopping_list_interest' and (x#>>'{}') !~ '^(item|product|category):.+$')) then
         raise exception 'Invalid audience dimension, operator or value.' using errcode='22023'; end if;
     end loop;
   end loop;
 end loop;
 if exists(select from jsonb_array_elements(p_groups) entry group by entry->>'id' having count(*)>1) then
   raise exception 'Each audience needs a unique ID.' using errcode='22023'; end if;
end $$;

create function public.hommio_sn_preview(p_customer bigint,p_channel text,p_groups jsonb)
returns jsonb language plpgsql stable set search_path='' as $$
begin
 perform public.hommio_sn_validate_groups(p_groups);
 return public.hommio_sn_count_groups(p_customer,p_channel,p_groups);
end $$;

create function public.hommio_sn_preview_card(p_customer bigint,p_channel text,p_sn text,p_groups jsonb)
returns jsonb language sql stable set search_path='' as $$
 with facts as materialized (select public.hommio_sn_facts(p_customer,p_channel,p_sn) as tags)
 select coalesce(jsonb_agg(jsonb_build_object('id',g->>'id','name',g->>'name','experience',g->'experience') order by ord),'[]')
 from facts cross join lateral jsonb_array_elements(p_groups) with ordinality groups(g,ord)
 where public.hommio_sn_group_match(tags,g)
$$;

create function public.hommio_sn_memberships(p_customer bigint,p_channel text,p_sn text)
returns table(campaign_id uuid,group_id uuid,experience jsonb,group_position bigint)
language sql stable set search_path='' as $$
 with campaigns as materialized (select k.id,k.sn_groups from public.hommio_campaign k
    where (k.customer_id,k.channel)=(p_customer,p_channel) and k.status='published' and k.sn_groups is not null
      and now() between k.starts_at and k.ends_at),
 facts as materialized (select public.hommio_sn_facts(p_customer,p_channel,p_sn) tags where exists(select from campaigns))
 select k.id,(g->>'id')::uuid,g->'experience',ord
 from facts cross join campaigns k cross join lateral jsonb_array_elements(k.sn_groups) with ordinality groups(g,ord)
 where public.hommio_sn_group_match(tags,g)
$$;

create function public.hommio_change_sn_campaign(p_customer bigint,p_channel text,p_action text,p_id uuid,p_revision integer,p_data jsonb)
returns jsonb language plpgsql set search_path='' as $$
declare groups jsonb:=p_data->'audienceGroups'; exp jsonb; outcome jsonb; target uuid; summary jsonb; prior public.hommio_campaign;
begin
 if p_data->>'audienceMode' is distinct from 'groups' or p_action not in ('draft','publish')
   or jsonb_typeof(groups) is distinct from 'array' or jsonb_array_length(groups)>20 then
   raise exception 'Invalid grouped campaign.' using errcode='22023'; end if;
 if p_action='draft' then return public.hommio_change_campaign(p_customer,p_channel,p_action,p_id,p_revision,p_data); end if;
 perform pg_advisory_xact_lock(hashtextextended('hommio_campaign:'||p_customer::text,0));
 if p_id is null then
   select * into prior from public.hommio_campaign where (customer_id,channel,creation_key)=(p_customer,p_channel,(p_data->>'creationKey')::uuid);
   if found then return jsonb_build_object('id',prior.id,'status',prior.status,'revision',prior.revision);end if;
 end if;
 perform public.hommio_sn_validate_groups(groups);
 for exp in select g->'experience' from jsonb_array_elements(groups) g loop
   if coalesce(exp->>'destinationType','') not in ('product','activity') or
     (exp->>'destinationType'='activity' and coalesce(exp->>'url','') !~* '^https://[^/?#[:space:]@]+([/?#]|$)') or
     (exp->>'destinationType'='product' and not exists(select from public.hommio_product p where
       (p.customer_id,p.channel,p.id::text)=(p_customer,p_channel,exp->>'productId') and p.url ~* '^https://[^/?#[:space:]@]+([/?#]|$)'
       and p.status is distinct from 'draft' and p.status is distinct from 'archived')) or length(exp->>'title')>100 or length(exp->>'detail')>120 then
     raise exception 'Choose a valid experience for each audience.' using errcode='22023';end if;
   if nullif(exp->>'couponId','') is not null and not exists(
     select from public.hommio_sn_coupons(p_customer,p_channel,greatest(now(),(p_data->>'startsAt')::timestamptz)) c where c.id::text=exp->>'couponId'
       and (p_channel<>'amazon' or exists(select from public.hommio_coupon_asin a join public.hommio_product p on upper(a.asin)=upper(p.asin)
         where a.coupon_id=c.id and (p.id::text,p.customer_id,p.channel)=(exp->>'productId',p_customer,p_channel) and exp->>'destinationType'='product'))
   ) then raise exception 'Choose an eligible coupon in this channel.' using errcode='22023'; end if;
 end loop;
 summary:=public.hommio_sn_preview(p_customer,p_channel,groups);
 exp:=groups->0->'experience';
 outcome:=public.hommio_change_campaign(p_customer,p_channel,'publish',p_id,p_revision,p_data||jsonb_build_object(
   'audienceMode','all','audience','[]'::jsonb,'surveyReward',null,'banner',public.hommio_sn_banner(p_data->'banner',exp,p_data->>'name')));
 target:=(outcome->>'id')::uuid;
 insert into public.hommio_audience_rule(customer_id,owner_type,owner_id,kind,dimension_key,operator,value)
   values(p_customer,'campaign',target,'dimension','sn_group_gate','eq','groups');
 update public.hommio_campaign set sn_groups=groups,sn_publish_summary=summary where id=target returning revision into p_revision;
 return outcome||jsonb_build_object('revision',p_revision);
end $$;

create function public.hommio_sn_coupons(p_customer bigint,p_channel text,p_at timestamptz)
returns table(id uuid,title text) language sql stable set search_path='' as $$
  select c.id,c.title
  from public.hommio_coupon c
  where (c.customer_id,c.channel)=(p_customer,p_channel)
    and c.external_id not like 'sample%' and (c.starts_at is null or c.starts_at<=p_at)
    and (c.ends_at is null or c.ends_at>p_at)
    and (
      (p_channel='amazon' and c.source='amazon' and lower(c.status)='active'
        and exists(select from public.hommio_coupon_asin a where a.coupon_id=c.id))
      or (p_channel='dtc' and c.source='shopify' and c.enabled
        and (c.status is null or lower(c.status)='active') and c.claim_limit is distinct from 0
        and not exists(select from public.hommio_integration i where i.customer_id=p_customer and i.provider='toki' and i.status='ready')
        and exists (
          select from public.fc_coupon_campaign f
          where (f.campaign_id,f.customer_id)=(c.campaign_id,c.customer_id) and f.status='active'
            and (f.starts_at is null or f.starts_at<=p_at) and (f.ends_at is null or f.ends_at>p_at)
            and not exists(select from public.fc_coupon_campaign_segments s where (s.customer_id,s.campaign_id)=(f.customer_id,f.campaign_id) and s.status='active')
            and (c.claim_limit is null or c.claim_limit > (select count(*) from public.fc_coupon_assignment a
              where (a.customer_id,a.campaign_id)=(f.customer_id,f.campaign_id) and a.assignment_reason='hommio_points_unlock'))
            and exists(select from public.fc_coupon_code code
              where (code.customer_id,code.campaign_id)=(f.customer_id,f.campaign_id) and (code.expires_at is null or code.expires_at>p_at)
                and case when f.distribution_mode='shared_code' then code.usage_mode='shared' and code.status in ('available','assigned')
                  else code.usage_mode='unique' and code.status='available' end)
        ))
    )
  order by c.title,c.id
$$;

create function public.hommio_sn_banner(p_base jsonb,p_experience jsonb,p_name text)
returns jsonb language sql immutable set search_path='' as $$
  select p_base || jsonb_build_object(
    'destinationType',p_experience->>'destinationType',
    'productId',case when p_experience->>'destinationType'='product' then p_experience->>'productId' end,
    'url',case when p_experience->>'destinationType'='activity' then p_experience->>'url' end,
    'title',coalesce(nullif(btrim(p_experience->>'title'),''),p_name),
    'detail',nullif(btrim(p_experience->>'detail'),''),
    'detailCaption',p_experience->>'couponCaption')
$$;

create or replace function public.hommio_member_home(p_sn text,p_tier text) returns jsonb language sql stable set search_path='' as $$
with ctx as (select * from public.hommio_card_context(p_sn)),
eligible as (
 select k.*,null::jsonb experience,0::bigint group_position from ctx c join public.hommio_campaign k using(customer_id,channel)
 where k.sn_groups is null and k.status='published' and now() between k.starts_at and k.ends_at
 and (not exists(select from public.hommio_audience_rule r where r.customer_id=c.customer_id and r.owner_type='campaign' and r.owner_id=k.id and r.kind='batch')
 or exists(select from public.hommio_audience_rule r where r.customer_id=c.customer_id and r.owner_type='campaign' and r.owner_id=k.id and r.kind='batch' and r.box_id=c.box_id))
 and not exists(select from public.hommio_audience_rule r where r.customer_id=c.customer_id and r.owner_type='campaign' and r.owner_id=k.id and r.kind='dimension'
 and not coalesce(r.dimension_key='membership_tier' and r.operator='eq' and lower(r.value)=lower(p_tier),false)
 and not exists(
 select from public.hommio_dimension_value d join public.hommio_dimension_def f on f.key=d.dimension_key
 where d.customer_id=c.customer_id and d.sn=c.sn and d.dimension_key=r.dimension_key and lower(d.value)=lower(r.value)
 and f.filterable and f.requires='always' and c.channel=any(f.channels) and r.operator='eq' and f.key in ('shopping_ingredient','amazon_asin')))
 union all
 select k.*,m.experience,m.group_position from ctx c cross join lateral public.hommio_sn_memberships(c.customer_id,c.channel,c.sn) m
 join public.hommio_campaign k on k.id=m.campaign_id
),
campaign_banners as (
 select case when resolved.payload->>'destinationType'='product'
             then jsonb_set(resolved.payload,'{url}',to_jsonb(p.url),true)
             else resolved.payload end as payload,
        b.id,b.sort,k.group_position,k.priority,k.id as owner
 from eligible k
 join public.hommio_content_block b on b.customer_id=k.customer_id and b.owner_type='campaign'
   and b.owner_id=k.id and b.block_type='hero'
 cross join lateral (select case when k.experience is null then b.payload else public.hommio_sn_banner(b.payload,k.experience,k.name) end payload) resolved
 left join public.hommio_product p on resolved.payload->>'destinationType'='product'
   and (p.id,p.customer_id,p.channel)=(case when resolved.payload->>'productId' ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
        then (resolved.payload->>'productId')::uuid end,k.customer_id,k.channel)
   and p.status is distinct from 'draft' and p.status is distinct from 'archived'
   and p.url ~* '^https://[^/?#[:space:]@]+([/?#]|$)'
 where resolved.payload->>'destinationType' is distinct from 'product' or p.id is not null
),
banners as (
 select * from campaign_banners
 union all
 select b.payload,b.id,b.sort,0,0,h.id from ctx c join public.hommio_channel_content h using(customer_id,channel)
 join public.hommio_content_block b on b.customer_id=c.customer_id and b.owner_type='default'
   and b.owner_id=h.id and b.block_type='hero' where not exists(select from campaign_banners)
),
products as (
 select p.id,p.title,p.url,p.image_url,p.price,i.position from ctx c join public.hommio_product_list_item i using(customer_id,channel)
 join public.hommio_product p on p.id=i.product_id where p.status is distinct from 'archived' and p.status is distinct from 'draft')
select jsonb_build_object('brand',c.brand,'channel',c.channel,'sn',c.sn,
 'banners',coalesce((select jsonb_agg(payload order by priority desc,owner,group_position,sort,id) from banners),'[]'::jsonb),
 'products',coalesce((select jsonb_agg(jsonb_build_object('id',id,'title',title,'url',url,'imageUrl',image_url,'price',price) order by position) from products),'[]'::jsonb),
 'campaignIds',coalesce((select jsonb_agg(owner order by priority desc,owner) from (select distinct owner,priority from campaign_banners) distinct_campaigns),'[]'::jsonb),
 'tag',(select tag from public.hommio_tracking t where (t.customer_id,t.channel)=(c.customer_id,c.channel)))
 from ctx c
$$;

create or replace function public.hommio_home(p_sn text) returns jsonb language sql stable set search_path='' as $$
 select public.hommio_member_home(p_sn,null)
$$;

create or replace function public.hommio_card_coupon_offers(p_customer bigint, p_sn text)
returns table(id uuid, title text, threshold integer, expires_at timestamptz, available boolean)
language sql stable set search_path = pg_catalog, public, pg_temp as $$
  select c.id, c.title, case when audience.offered then 0 else rule.points end, least(c.ends_at, campaign.ends_at),
    (public.fc_campaign_unavailability(p_customer, campaign.campaign_id, card.magnet_id) is null
      and (c.claim_limit is null or c.claim_limit > (
        select count(*) from public.fc_coupon_assignment a
        where a.customer_id=p_customer and a.campaign_id=campaign.campaign_id
          and a.assignment_reason='hommio_points_unlock'))
      and exists(select 1 from public.fc_coupon_code code where code.customer_id=p_customer
        and code.campaign_id=campaign.campaign_id and (code.expires_at is null or code.expires_at > now())
        and case when campaign.distribution_mode='shared_code'
          then code.usage_mode='shared' and code.status in ('available','assigned')
          else code.usage_mode='unique' and code.status='available' end))
  from public.hommio_card_context(p_sn) ctx
  join public.hommio_card card on card.customer_id=ctx.customer_id and card.sn=ctx.sn
  join public.hommio_coupon c on c.customer_id=card.customer_id and c.channel=ctx.channel
  left join public.hommio_coupon_unlock rule on rule.coupon_id=c.id and rule.condition_key='points' and rule.audience='everyone'
  join public.fc_coupon_campaign campaign on campaign.customer_id=c.customer_id and campaign.campaign_id=c.campaign_id
  cross join lateral (select exists (
    select from public.hommio_sn_memberships(ctx.customer_id,ctx.channel,ctx.sn) m
     where m.experience->>'couponId'=c.id::text
  ) as offered) audience
  where (audience.offered or rule.coupon_id is not null) and card.customer_id=p_customer and card.magnet_id is not null and ctx.channel='dtc'
    and c.source='shopify' and c.enabled and (c.status is null or lower(c.status)='active')
    and (c.starts_at is null or c.starts_at<=now()) and (c.ends_at is null or c.ends_at>now())
    and campaign.status='active' and (campaign.starts_at is null or campaign.starts_at<=now())
    and (campaign.ends_at is null or campaign.ends_at>now())
    and not exists(select 1 from public.hommio_integration i where i.customer_id=p_customer and i.provider='toki' and i.status='ready')
    and not exists(select 1 from public.fc_coupon_campaign_segments s where s.customer_id=p_customer and s.campaign_id=campaign.campaign_id and s.status='active')
    and not exists(select 1 from public.fc_coupon_assignment a where a.customer_id=p_customer
      and a.campaign_id=campaign.campaign_id and a.magnet_id=card.magnet_id)
  order by 3, c.title, c.id
$$;

-- Used by listing, submit and reward delivery. A missing standard fact cannot fall through to the old value table.
create function public.hommio_sn_survey_rules(p_customer bigint,p_channel text,p_sn text,p_box uuid,p_id uuid,p_tier text)
returns boolean language sql stable set search_path='' as $$
 with rules as materialized (select r.*,d.key standard from public.hommio_audience_rule r
   left join public.hommio_sn_dimension d on d.key=r.dimension_key
   where (r.customer_id,r.owner_type,r.owner_id)=(p_customer,'survey',p_id)),
 facts as materialized (select public.hommio_sn_facts(p_customer,p_channel,p_sn) tags
   where exists(select from rules where standard is not null))
 select not exists(select from rules r where not coalesce(case
   when r.kind='batch' then r.box_id=p_box
   when r.kind<>'dimension' or r.operator<>'eq' then false
   when r.standard is not null then public.hommio_sn_matches((select tags from facts),
     coalesce(r.sn_filter,jsonb_build_object('filter',r.dimension_key,'operator','is','values',jsonb_build_array(r.value))))
   when r.dimension_key='membership_tier' then lower(p_tier)=lower(r.value)
   else exists(select from public.hommio_dimension_value d join public.hommio_dimension_def f on f.key=d.dimension_key
     where (d.customer_id,d.sn,d.dimension_key)=(p_customer,p_sn,r.dimension_key) and lower(d.value)=lower(r.value)
       and f.filterable and f.requires='always' and p_channel=any(f.channels)) end,false))
$$;

create function public.hommio_sn_reward_surveys(p_customer bigint,p_channel text,p_sn text,p_ids uuid[])
returns setof uuid language sql stable set search_path='' as $$
 select s.id from public.hommio_card_context(p_sn) c join public.hommio_survey s using(customer_id,channel)
 where (c.customer_id,c.channel)=(p_customer,p_channel) and s.id=any(p_ids)
   and public.hommio_sn_survey_rules(p_customer,p_channel,p_sn,c.box_id,s.id,null)
$$;
create or replace function public.hommio_earn_surveys(p_sn text, p_id uuid default null)
returns jsonb language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', s.id, 'title', s.title, 'questions', questions.items,
    'points', case when exists (
      select 1 from public.hommio_integration i
      where i.customer_id=c.customer_id and i.provider='toki' and i.status='ready'
    ) then 0 else greatest(0, least(coalesce(s.points,0), coalesce(s.max_points - awarded.total,s.points,0))) end
  ) order by s.ends_at,s.id), '[]'::jsonb)
  from public.hommio_card_context(p_sn) c
  join public.hommio_survey s on (s.customer_id,s.channel)=(c.customer_id,c.channel)
  cross join lateral (
    select jsonb_agg(jsonb_build_object('id',q.id,'prompt',q.prompt,'required',q.required,'options',q.options)
      order by q.position,q.id) as items
    from public.hommio_survey_question q where q.survey_id=s.id
  ) questions
  cross join lateral (
    select max(r.created_at) as latest from public.hommio_survey_response r where r.survey_id=s.id and r.sn=c.sn
  ) response
  cross join lateral (
    select coalesce(sum((e.properties->>'points_awarded')::integer),0) as total
    from public.hommio_event e where e.customer_id=c.customer_id and e.sn=c.sn and e.channel=c.channel
      and e.name='complete_survey' and e.properties->>'survey_id'=s.id::text
      and jsonb_typeof(e.properties->'points_awarded')='number'
  ) awarded
  where c.channel='dtc' and (p_id is null or s.id=p_id) and coalesce(s.lifecycle_state,'scheduled')='scheduled'
    and now() between s.starts_at and s.ends_at
    and (s.lifecycle_state is null or now()<s.ends_at)
    and questions.items is not null
    and (response.latest is null or s.repeat_days > 0
      and now()-response.latest >= make_interval(days=>s.repeat_days))
    and public.hommio_sn_survey_rules(c.customer_id,c.channel,c.sn,c.box_id,s.id,null)
    and not exists (
      select from public.hommio_content_block b join public.hommio_campaign k
        on (k.id,k.customer_id,k.channel)=(b.owner_id,c.customer_id,c.channel)
      where b.customer_id=c.customer_id and b.owner_type='campaign'
        and b.block_type='survey_coupon_reward' and b.payload->>'surveyId'=s.id::text
        and k.status='published' and now() between k.starts_at and k.ends_at
    )
$$;

create or replace function public.hommio_toki_earn_surveys(p_sn text,p_id uuid,p_hash text,p_tier text)
returns jsonb language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', s.id, 'title', s.title, 'questions', questions.items,
    'requiresLogin',coalesce(s.points,0)>0 and who.shopper is null,
    'points',greatest(0,least(coalesce(s.points,0),coalesce(s.max_points-awarded.total,s.points,0)))
  ) order by s.ends_at,s.id), '[]'::jsonb)
  from public.hommio_card_program_context(p_sn) c
  cross join lateral (select public.hommio_toki_identity(c.customer_id,p_sn,p_hash)->>'shopper' as shopper) who
  join public.hommio_survey s on (s.customer_id,s.channel)=(c.customer_id,c.channel)
  cross join lateral (
    select jsonb_agg(jsonb_build_object('id',q.id,'prompt',q.prompt,'required',q.required,'options',q.options)
      order by q.position,q.id) as items
    from public.hommio_survey_question q where q.survey_id=s.id
  ) questions
  cross join lateral (
    select max(r.created_at) as latest from public.hommio_survey_response r where r.survey_id=s.id and (case when coalesce(s.points,0)>0 then r.toki_shopper=who.shopper else r.sn=c.sn end)
  ) response
  cross join lateral (
    select coalesce(sum((e.properties->>'points_requested')::integer),0) as total
    from public.hommio_event e where e.customer_id=c.customer_id and e.properties->>'toki_shopper'=who.shopper and e.channel=c.channel
      and e.name='complete_survey' and e.properties->>'survey_id'=s.id::text
      and jsonb_typeof(e.properties->'points_requested')='number'
  ) awarded
  where c.toki and c.channel='dtc' and (p_id is null or s.id=p_id) and coalesce(s.lifecycle_state,'scheduled')='scheduled'
    and now() between s.starts_at and s.ends_at
    and (s.lifecycle_state is null or now()<s.ends_at)
    and questions.items is not null
    and (response.latest is null or s.repeat_days > 0
      and now()-response.latest >= make_interval(days=>s.repeat_days))
    and public.hommio_sn_survey_rules(c.customer_id,c.channel,c.sn,c.box_id,s.id,case when who.shopper is not null then p_tier end)
    and not exists (
      select from public.hommio_content_block b join public.hommio_campaign k
        on (k.id,k.customer_id,k.channel)=(b.owner_id,c.customer_id,c.channel)
      where b.customer_id=c.customer_id and b.owner_type='campaign'
        and b.block_type='survey_coupon_reward' and b.payload->>'surveyId'=s.id::text
        and k.status='published' and now() between k.starts_at and k.ends_at
    )
$$;

create or replace function public.hommio_survey_target_options(p_customer bigint, p_channel text) returns jsonb
language sql stable set search_path = '' as $$
  with boxes as (
    select b.id, b.box_code
    from public.hommio_box b join public.hommio_order_channel o using (customer_id,order_id)
    where b.customer_id=p_customer and o.channel=p_channel
  ), observed as (
    select distinct d.dimension_key, d.value
    from public.hommio_dimension_value d
    join public.hommio_card c using (customer_id,sn)
    join boxes b on b.id=c.box_id
    where d.customer_id=p_customer and nullif(btrim(d.value),'') is not null
  ), choices as (
    select f.key, f.label, jsonb_agg(jsonb_build_object('value',o.value,'label',o.value) order by o.value) as options
    from observed o join public.hommio_dimension_def f on f.key=o.dimension_key
    where not exists(select from public.hommio_sn_dimension sd where sd.key=f.key) and f.filterable and f.requires='always' and f.grain='sn' and p_channel=any(f.channels)
    group by f.key, f.label
    union all
    select 'membership_tier','Membership tier',jsonb_agg(jsonb_build_object('value',t.name,'label',t.name) order by t.name)
    from public.hommio_toki_tier t where t.customer_id=p_customer and public.hommio_toki_program(p_customer,p_channel)
    having count(*)>0
    union all
    select 'batch','Batch',jsonb_agg(jsonb_build_object('value',id,'label',box_code) order by box_code,id) from boxes having count(*)>0
  )
  select public.hommio_sn_catalog(p_customer,p_channel)||coalesce(jsonb_agg(to_jsonb(choices) order by label,key),'[]'::jsonb) from choices
$$;

create or replace function public.hommio_campaign_v11_list(p_customer bigint,p_channel text)
returns jsonb language sql stable set search_path = '' as $$
  with campaigns as (
    select k.id,k.name,k.description,k.priority,k.status,k.revision,k.updated_at,k.starts_at,k.ends_at,k.draft_payload,k.sn_groups,k.sn_publish_summary,
      coalesce((select jsonb_agg(
        case r.kind when 'batch' then jsonb_build_object('kind','batch','boxId',r.box_id)
          else jsonb_build_object('kind','dimension','dimensionKey',r.dimension_key,'value',r.value) end
        order by r.kind,r.id)
        from public.hommio_audience_rule r where (r.customer_id,r.owner_type,r.owner_id)=(k.customer_id,'campaign',k.id)), '[]') as audience,
      coalesce((select jsonb_agg(jsonb_build_object('block_type',b.block_type,'payload',b.payload) order by b.sort,b.id)
        from public.hommio_content_block b where (b.customer_id,b.owner_type,b.owner_id)=(k.customer_id,'campaign',k.id)
          and b.block_type in ('hero','banner','survey_coupon_reward')), '[]') as blocks
    from public.hommio_campaign k where (k.customer_id,k.channel)=(p_customer,p_channel)
  )
  select coalesce(jsonb_agg(jsonb_build_object('id',id,'name',name,'description',description,'priority',priority,'status',status,
    'revision',revision,'updatedAt',updated_at,'startsAt',starts_at,'endsAt',ends_at,'draft',draft_payload,'audience',audience,
    'blocks',blocks,'audienceGroups',sn_groups,'audienceSummary',sn_publish_summary,'audienceVersion',case when sn_groups is not null then 'sn-v1' end) order by updated_at desc nulls last,starts_at desc,id),'[]'::jsonb)
  from campaigns
$$;

do $permissions$
 declare fn regprocedure;
 begin
   for fn in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid=p.pronamespace
     where n.nspname='public' and (p.proname like 'hommio\_sn\_%' escape '\' or p.proname='hommio_change_sn_campaign')
   loop
     execute format('revoke all on function %s from public,anon,authenticated',fn);
     execute format('grant execute on function %s to service_role',fn);
   end loop;
 end $permissions$;

create or replace function public.hommio_save_survey(
  p_customer_id bigint, p_id uuid, p_channel text, p_title text,
  p_starts_at timestamptz, p_ends_at timestamptz, p_points integer,
  p_max_points integer, p_repeat_days integer, p_audience jsonb, p_questions jsonb
) returns jsonb
language plpgsql set search_path = '' as $$
declare
  saved_id uuid := p_id;
  saved_questions jsonb;
  has_history boolean;
begin
  if p_id is null then
    insert into public.hommio_survey (customer_id, channel, title, starts_at, ends_at, points, max_points, repeat_days)
    values (p_customer_id, p_channel, p_title, p_starts_at, p_ends_at, p_points, p_max_points, p_repeat_days)
    returning id into saved_id;
  else
    -- Campaign submissions hold the shared form of this lock before validating questions.
    perform pg_advisory_xact_lock(hashtextextended('hommio_campaign:' || p_customer_id::text, 0));
    -- A response's parent foreign key also takes a conflicting row lock.
    perform 1 from public.hommio_survey s
      where s.id = p_id and s.customer_id = p_customer_id and s.channel = p_channel
      for update;
    if not found then raise exception 'Survey is not on this channel'; end if;

    select exists (select 1 from public.hommio_survey_response r where r.survey_id = p_id)
      into has_history;
    -- Older databases may receive this guard before the Campaign survey migration.
    if not has_history and to_regclass('public.hommio_campaign_survey_completion') is not null then
      select exists (
        select 1 from public.hommio_campaign_survey_completion c
        where c.customer_id = p_customer_id and c.channel = p_channel and c.survey_id = p_id
      ) into has_history;
    end if;
    if has_history then
      raise exception 'This survey has responses. Create a new survey to make changes.' using errcode = '55000';
    end if;

    update public.hommio_survey
      set title = p_title, starts_at = p_starts_at, ends_at = p_ends_at,
        points = p_points, max_points = p_max_points, repeat_days = p_repeat_days
      where id = saved_id;
    delete from public.hommio_audience_rule
      where customer_id = p_customer_id and owner_type = 'survey' and owner_id = saved_id;
    delete from public.hommio_survey_question where survey_id = saved_id;
  end if;

  insert into public.hommio_audience_rule (customer_id, owner_type, owner_id, kind, box_id, dimension_key, operator, value, sn_filter)
    select p_customer_id, 'survey', saved_id, rule->>'kind', (rule->>'boxId')::uuid,
      rule->>'dimensionKey', 'eq', rule->>'value',rule->'snFilter' from jsonb_array_elements(p_audience) rule;

  if exists(select from jsonb_array_elements(p_questions) q
      where nullif(q->>'audienceKey','') is not null and not exists(
        select from public.hommio_sn_dimension d where d.key=q->>'audienceKey'
        and exists(select from jsonb_array_elements_text(q->'options') a where a=any(d.choices)
          and (d.key<>'subscription_interest' or a='Interested')))) then
    raise exception 'Include a standard answer for the selected audience dimension.' using errcode='22023';
  end if;
  with stored as (
    insert into public.hommio_survey_question (survey_id, prompt, required, position, options, audience_key)
      select saved_id, question->>'prompt', (question->>'required')::boolean, pos - 1,
        array(select jsonb_array_elements_text(question->'options')),nullif(question->>'audienceKey','')
      from jsonb_array_elements(p_questions) with ordinality items(question, pos)
      returning id, prompt, required, position, options
  )
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'prompt', prompt, 'required', required,
    'options', options) order by position), '[]'::jsonb)
    into saved_questions from stored;
  return jsonb_build_object('id', saved_id, 'questions', saved_questions);
end;
$$;

create function public.hommio_sn_edit_survey(p_customer bigint,p_channel text,p_action text,p_id uuid,p_revision integer,p_data jsonb)
returns jsonb language plpgsql set search_path='' as $$
declare result jsonb;
begin
 result:=public.hommio_change_survey(p_customer,p_channel,p_action,p_id,p_revision,p_data);
 if p_action='copy' then
   update public.hommio_audience_rule dst set sn_filter=src.sn_filter
   from public.hommio_audience_rule src where (dst.customer_id,dst.owner_type,dst.owner_id)=(p_customer,'survey',(result->>'id')::uuid)
     and (src.customer_id,src.owner_type,src.owner_id)=(p_customer,'survey',p_id)
     and (src.dimension_key,src.value)=(dst.dimension_key,dst.value) and src.sn_filter is not null;
   update public.hommio_survey_question dst set audience_key=src.audience_key
   from public.hommio_survey_question src where src.survey_id=p_id and dst.survey_id=(result->>'id')::uuid
     and dst.position=src.position and src.audience_key is not null and dst.audience_key is distinct from src.audience_key;
 end if;
 return result;
end $$;
revoke all on function public.hommio_sn_edit_survey(bigint,text,text,uuid,integer,jsonb) from public,anon,authenticated;
grant execute on function public.hommio_sn_edit_survey(bigint,text,text,uuid,integer,jsonb) to service_role;

create function public.hommio_sn_check_survey_filter() returns trigger language plpgsql set search_path='' as $$
declare d public.hommio_sn_dimension; rule jsonb;
begin
 if new.owner_type<>'survey' or new.kind<>'dimension' then return new;end if;
 select * into d from public.hommio_sn_dimension where key=new.dimension_key;
 if not found then
   if new.sn_filter is not null then raise exception 'Invalid survey dimension' using errcode='22023';end if;
   return new;
 end if;
 rule:=coalesce(new.sn_filter,jsonb_build_object('filter',d.key,'operator',case when d.multiple then 'any' else 'is' end,'values',jsonb_build_array(new.value)));
 if rule->>'filter' is distinct from d.key or rule->'values'->>0 is distinct from new.value then
   raise exception 'Invalid survey audience value' using errcode='22023';
 end if;
 perform public.hommio_sn_validate_groups(jsonb_build_array(jsonb_build_object('id',new.id,'name','Survey','type','custom',
   'filters',jsonb_build_array(jsonb_build_array(rule)),'exclusions','[]'::jsonb)));
 return new;
end $$;
create trigger hommio_sn_check_survey_filter before insert or update on public.hommio_audience_rule
for each row execute function public.hommio_sn_check_survey_filter();
revoke all on function public.hommio_sn_check_survey_filter() from public,anon,authenticated;

create or replace function public.hommio_submit_campaign_survey(
  p_customer_id bigint, p_channel text, p_sn text, p_survey_id uuid, p_campaign_id uuid,
  p_coupon_id uuid, p_fc_user_id text, p_magnet_id bigint, p_answers jsonb
) returns jsonb
language plpgsql set search_path = public, pg_temp as $$
declare
  completion hommio_campaign_survey_completion%rowtype;
  shopper fc_user_identity%rowtype;
  issuer fc_coupon_campaign%rowtype;
  coupon_code fc_coupon_code%rowtype;
  selected_assignment uuid;
  result jsonb;
  coupon_title text;
begin
  select * into shopper from fc_user_identity
    where fc_user_id = p_fc_user_id and magnet_id = p_magnet_id and customer_id = p_customer_id
      and shopify_customer_id is not null for update;
  if not found then raise exception 'Sign in on this card to complete the survey'; end if;
  perform pg_advisory_xact_lock_shared(hashtextextended('hommio_campaign:' || p_customer_id::text, 0));
  perform pg_advisory_xact_lock(hashtextextended(concat_ws(':', 'hommio_survey', p_customer_id, p_sn, p_survey_id), 0));

  select * into completion from hommio_campaign_survey_completion s
    where s.customer_id = p_customer_id and s.channel = p_channel and s.sn = p_sn and s.survey_id = p_survey_id;
  if found and completion.fc_user_id <> p_fc_user_id then return jsonb_build_object('state', 'completed'); end if;
  if completion.submission_id is null then
    if exists(select 1 from hommio_survey_response r where r.sn = p_sn and r.survey_id = p_survey_id) then
      return jsonb_build_object('state', 'completed');
    end if;
    if p_answers is null or not exists (
      select 1 from hommio_campaign c
        join hommio_content_block b on b.owner_id = c.id and b.customer_id = c.customer_id
        join hommio_survey s on s.id = p_survey_id and s.customer_id = c.customer_id and s.channel = c.channel
      where c.id = p_campaign_id and c.customer_id = p_customer_id and c.channel = p_channel
        and c.status = 'published' and now() between c.starts_at and c.ends_at
        and now() between s.starts_at and s.ends_at
        and coalesce(s.lifecycle_state,'scheduled')='scheduled'
        and exists(select from public.hommio_card_context(p_sn) card where (card.customer_id,card.channel)=(p_customer_id,p_channel)
          and public.hommio_sn_survey_rules(card.customer_id,card.channel,p_sn,card.box_id,s.id,null))
        and (public.hommio_home(p_sn)->'campaignIds') ? c.id::text
        and b.owner_type = 'campaign' and b.block_type = 'survey_coupon_reward'
        and b.payload->>'surveyId' = p_survey_id::text and b.payload->>'couponId' = p_coupon_id::text
    ) then raise exception 'This card is outside the survey reward window'; end if;

    if exists (
      select 1 from jsonb_array_elements(p_answers) a
      where not exists(select 1 from hommio_survey_question q where q.id::text = a->>'questionId'
        and q.survey_id = p_survey_id and a->>'option' = any(q.options))
    ) or exists (
      select 1 from hommio_survey_question q where q.survey_id = p_survey_id and q.required
        and not exists(select 1 from jsonb_array_elements(p_answers) a where a->>'questionId' = q.id::text)
    ) or exists (
      select 1 from jsonb_array_elements(p_answers) a group by a->>'questionId' having count(*) > 1
    ) then raise exception 'Survey answers are invalid'; end if;

    insert into hommio_campaign_survey_completion (customer_id, channel, sn, survey_id, campaign_id, coupon_id, fc_user_id)
      values (p_customer_id, p_channel, p_sn, p_survey_id, p_campaign_id, p_coupon_id, p_fc_user_id) returning * into completion;
    insert into hommio_survey_response (survey_id, question_id, sn, answer, created_at, submission_id)
      select p_survey_id, (answer->>'questionId')::uuid, p_sn, answer->>'option', completion.submitted_at, completion.submission_id
      from jsonb_array_elements(p_answers) answer;
    insert into hommio_event (customer_id, channel, sn, name, occurred_at, properties)
      values (p_customer_id, p_channel, p_sn, 'complete_survey', completion.submitted_at,
        jsonb_build_object('survey_id', p_survey_id, 'submission_id', completion.submission_id));
  end if;

  select title into coupon_title from hommio_coupon where id = completion.coupon_id and customer_id = p_customer_id;
  if completion.issue_state <> 'issued' then
    begin
      select f.* into issuer from hommio_coupon c join fc_coupon_campaign f on f.customer_id = c.customer_id
        and (f.campaign_id = c.campaign_id or (c.campaign_id is null and f.shopify_discount_node_id = c.external_id))
      where c.id = completion.coupon_id and c.customer_id = p_customer_id and c.channel = p_channel
        and c.source = 'shopify' and c.enabled is true and coalesce(c.claim_limit, 1) > 0
        and now() >= coalesce(c.starts_at, '-infinity') and now() <= coalesce(c.ends_at, 'infinity')
        and f.status = 'active' and f.shopify_discount_node_id is not null
        and now() >= coalesce(f.starts_at, '-infinity') and now() <= coalesce(f.ends_at, 'infinity')
      order by f.campaign_id limit 1;
      if not found then raise exception 'Coupon source is unavailable'; end if;

      select a.assignment_id into selected_assignment from fc_coupon_assignment a join fc_coupon_code cc on cc.coupon_code_id = a.coupon_code_id
        where a.customer_id = p_customer_id and a.campaign_id = issuer.campaign_id
          and a.magnet_id = p_magnet_id and a.fc_user_id = p_fc_user_id
          and now() <= coalesce(cc.expires_at, 'infinity') and cc.status <> 'redeemed' order by a.assigned_at desc limit 1;
      if selected_assignment is null then
        select * into coupon_code from fc_coupon_code cc
          where cc.customer_id = p_customer_id and cc.campaign_id = issuer.campaign_id
            and (issuer.distribution_mode = 'shared_code' and cc.usage_mode = 'shared' and cc.status in ('available', 'assigned')
              or issuer.distribution_mode <> 'shared_code' and cc.usage_mode = 'unique' and cc.status = 'available')
            and now() <= coalesce(cc.expires_at, 'infinity')
          order by cc.created_at, cc.coupon_code_id limit 1 for update skip locked;
        if not found then raise exception 'No available coupon codes'; end if;
        if not fc_campaign_is_allocatable(p_customer_id, issuer.campaign_id, p_magnet_id) then raise exception 'Coupon limit reached'; end if;
        if issuer.distribution_mode = 'shared_code' then
          result := fc_finalize_shared_coupon_assignment(coupon_code.coupon_code_id, p_customer_id, issuer.campaign_id,
            p_fc_user_id, p_magnet_id, shopper.email, shopper.klaviyo_profile_id, shopper.shopify_customer_id, p_channel,
            'task_completed', coalesce(coupon_code.shopify_discount_node_id, issuer.shopify_discount_node_id),
            coupon_code.shopify_redeem_code_id, coalesce(coupon_code.expires_at, issuer.ends_at));
        else
          result := fc_finalize_coupon_assignment(coupon_code.coupon_code_id, p_customer_id, issuer.campaign_id,
            p_fc_user_id, p_magnet_id, shopper.email, shopper.klaviyo_profile_id, shopper.shopify_customer_id, p_channel,
            'task_completed', coalesce(coupon_code.shopify_discount_node_id, issuer.shopify_discount_node_id),
            coupon_code.shopify_redeem_code_id, coalesce(coupon_code.expires_at, issuer.ends_at));
        end if;
        selected_assignment := (result->'assignment'->>'assignment_id')::uuid;
      end if;
      if selected_assignment is null then raise exception 'Coupon was not assigned'; end if;
      update hommio_campaign_survey_completion set assignment_id = selected_assignment, issue_state = 'issued'
        where submission_id = completion.submission_id returning * into completion;
    exception when others then
      update hommio_campaign_survey_completion set issue_state = 'failed'
        where submission_id = completion.submission_id returning * into completion;
    end;
  end if;
  return jsonb_build_object('state', completion.issue_state, 'submissionId', completion.submission_id, 'couponTitle', coupon_title);
end;
$$;

create or replace function public.hommio_campaign_v11_counts(p_customer bigint,p_channel text)
returns jsonb language sql stable set search_path = '' as $$
  with campaign_rules as (
    select k.id, case when k.status='draft' then k.draft_payload->'audience' else (
      select coalesce(jsonb_agg(jsonb_build_object('kind',r.kind,'boxId',r.box_id,
        'dimensionKey',r.dimension_key,'value',r.value,'operator',r.operator)),'[]'::jsonb)
      from public.hommio_audience_rule r where (r.customer_id,r.owner_type,r.owner_id)=(k.customer_id,'campaign',k.id)
    ) end as rules,k.status,k.draft_payload->>'audienceMode' as mode
    from public.hommio_campaign k where (k.customer_id,k.channel)=(p_customer,p_channel) and k.sn_groups is null
  ), cards as (
    select c.sn,c.box_id
    from public.hommio_card c join public.hommio_box b on (c.customer_id,c.box_id)=(b.customer_id,b.id)
    join public.hommio_order_channel o on (b.customer_id,b.order_id)=(o.customer_id,o.order_id)
    where c.customer_id=p_customer and o.channel=p_channel
  )
  select coalesce((select jsonb_object_agg(id,public.hommio_sn_count_groups(p_customer,p_channel,sn_groups)->'unique')
    from public.hommio_campaign where (customer_id,channel)=(p_customer,p_channel) and sn_groups is not null),'{}'::jsonb) || coalesce(jsonb_object_agg(k.id,(select count(*) from cards c
    where public.hommio_campaign_v11_matches(p_customer,p_channel,c.sn,c.box_id,k.rules))),'{}'::jsonb)
  from campaign_rules k
  where not exists(select from jsonb_array_elements(k.rules) r where r->>'dimensionKey'='membership_tier') and jsonb_typeof(k.rules)='array' and (k.status<>'draft' or k.mode='all' or jsonb_array_length(k.rules)>0)
$$;
