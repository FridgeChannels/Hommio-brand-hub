-- Only platform-verified cards can contribute to the production audience.
alter table public.hommio_campaign
  add column audience_groups jsonb,
  add column audience_summary jsonb,
  add constraint hommio_campaign_audience_scope unique (id,customer_id,channel);

create table public.hommio_audience_household (
  household_id uuid primary key default gen_random_uuid(),
  customer_id bigint not null,
  channel text not null check (channel in ('dtc','amazon')),
  sn text not null,
  environment text not null check (environment in ('production','demo','legacy')),
  eligible_since timestamptz not null,
  revoked_at timestamptz,
  unique(customer_id,sn),
  unique(household_id,customer_id,channel),
  foreign key(customer_id,sn) references public.hommio_card(customer_id,sn) on delete cascade
);

create table public.hommio_audience_setting (
  singleton boolean primary key default true check (singleton),
  minimum_publish integer not null default 10 check (minimum_publish >= 1),
  intent_days integer not null default 14 check (intent_days > 0),
  behavior_days integer not null default 30 check (behavior_days > 0),
  new_days integer not null default 7 check (new_days > 0),
  inactive_days integer not null default 30 check (inactive_days > 0)
);
insert into public.hommio_audience_setting default values;

create table public.hommio_audience_filter (
  id text primary key,
  label text not null,
  category text not null,
  data_type text not null,
  operators text[] not null,
  missing_status text not null default 'Collecting Data',
  allowed_values text[]
);
insert into public.hommio_audience_filter (id,label,category,data_type,operators,missing_status,allowed_values)
values
 ('product_category','Product Category','Product Preferences','multi',array['any','all','none'],'Collecting Data',null),
 ('specific_product','Specific Product','Product Preferences','resource',array['contains','not_contains'],'Collecting Data',null),
 ('flavor_preference','Flavor Preference','Product Preferences','multi',array['any','all','none'],'Collecting Data',null),
 ('product_attributes','Product Attributes','Product Preferences','multi',array['any','all','none'],'Collecting Data',null),
 ('consumption_occasion','Consumption Occasion','Product Preferences','multi',array['any','all','none'],'Collecting Data',null),
 ('product_pairing_interest','Product Pairing Interest','Product Preferences','resource',array['contains','not_contains'],'Collecting Data',null),
 ('shopping_list_interest','Shopping List Interest','Shopping Behavior','resource',array['contains','not_contains'],'Collecting Data',null),
 ('purchase_intent','Purchase Intent','Shopping Behavior','single',array['is','is_not'],'Collecting Data',array['High','Medium','Low']),
 ('replenishment_cycle','Replenishment Cycle','Shopping Behavior','single',array['is','is_not'],'Requires Integration',array['Weekly','Biweekly','Monthly']),
 ('purchase_history','Purchase History','Shopping Behavior','single',array['is','is_not'],'Requires Integration',array['First-time','Repeat Buyer','No Verified Purchase']),
 ('subscription_interest','Subscription Interest','Shopping Behavior','single',array['is','is_not'],'Requires Integration',array['Interested','Active Subscriber','Not Subscribed']),
 ('purchase_channel','Purchase Channel','Shopping Behavior','single',array['is','is_not'],'Requires Integration',array['DTC','Amazon','Both']),
 ('price_preference','Price Preference','Price & Promotion','single',array['is','is_not'],'Collecting Data',array['Budget','Mid-range','Premium']),
 ('price_sensitivity','Price Sensitivity','Price & Promotion','single',array['is','is_not'],'Requires Integration',array['High','Medium','Low']),
 ('coupon_engagement','Coupon Engagement','Price & Promotion','single',array['is','is_not'],'Collecting Data',array['High','Medium','Low']),
 ('household_size','Household Size','Household Profile','single',array['is','is_not'],'Collecting Data',array['1','2','3–4','5+']),
 ('active_time','Active Time','Household Profile','multi',array['any','all','none'],'Collecting Data',array['Morning','Afternoon','Evening','Night']),
 ('engagement_level','Engagement Level','Household Profile','single',array['is','is_not'],'Collecting Data',array['Highly Active','Active','Occasional','Dormant']),
 ('content_interest','Content Interest','Content Interests','multi',array['any','all','none'],'Collecting Data',array['Recipes','Fitness','Product Reviews','Lifestyle']),
 ('recipe_interest','Recipe Interest','Content Interests','multi',array['any','all','none'],'Collecting Data',array['Breakfast','Lunch','Dinner','Dessert','Meal Prep']);

create table public.hommio_audience_evidence (
  tag_id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.hommio_audience_household on delete cascade,
  filter_id text not null references public.hommio_audience_filter,
  value text not null check (length(btrim(value)) between 1 and 160),
  evidence_type text not null check (evidence_type in ('survey','community','recipe','catalog','merchant_order','membership','quikr_classification','behavior')),
  confidence numeric not null check (confidence between 0 and 1),
  evidence_count integer not null check (evidence_count > 0),
  first_observed_at timestamptz not null,
  last_observed_at timestamptz not null,
  expires_at timestamptz not null,
  environment text not null check (environment in ('production','demo','legacy')),
  revoked_at timestamptz,
  check (first_observed_at <= last_observed_at and last_observed_at < expires_at)
);
create index on public.hommio_audience_evidence(household_id,filter_id,last_observed_at desc)
  where environment='production' and revoked_at is null;
create index on public.hommio_audience_household(customer_id,channel,sn)
  where environment='production' and revoked_at is null;
create index on public.hommio_event(customer_id,channel,sn,occurred_at)
  where name in ('open_card','recommendation_click','community_product_click','outbound_jump','claim_coupon');

create table public.hommio_saved_audience (
  id uuid primary key default gen_random_uuid(),
  customer_id bigint not null references public.customer(id),
  channel text not null check (channel in ('dtc','amazon')),
  name text not null check (length(btrim(name)) between 1 and 100),
  description text not null default '' check (length(description)<=500),
  rules jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on public.hommio_saved_audience(customer_id,channel,updated_at desc);

create table public.hommio_audience_assignment (
  campaign_id uuid not null,
  household_id uuid not null,
  customer_id bigint not null,
  channel text not null,
  group_id uuid not null,
  primary key (campaign_id,household_id),
  foreign key(campaign_id,customer_id,channel) references public.hommio_campaign(id,customer_id,channel) on delete cascade,
  foreign key(household_id,customer_id,channel) references public.hommio_audience_household(household_id,customer_id,channel) on delete cascade
);
create index on public.hommio_audience_assignment(household_id,campaign_id);
alter table public.hommio_audience_household enable row level security;
alter table public.hommio_audience_filter enable row level security;
alter table public.hommio_audience_setting enable row level security;
alter table public.hommio_audience_evidence enable row level security;
alter table public.hommio_saved_audience enable row level security;
alter table public.hommio_audience_assignment enable row level security;
revoke all on public.hommio_audience_household,public.hommio_audience_filter,public.hommio_audience_setting,
  public.hommio_audience_evidence,public.hommio_saved_audience,public.hommio_audience_assignment from public,anon,authenticated;
grant select,insert,update,delete on public.hommio_audience_household,public.hommio_audience_evidence,
  public.hommio_saved_audience,public.hommio_audience_assignment to service_role;
grant select,update on public.hommio_audience_setting to service_role;
grant select on public.hommio_audience_filter to service_role;

-- Bind incoming registered-card events to their staff-verified environment.
create function public.hommio_set_audience_event_environment()
returns trigger language plpgsql set search_path='' as $$
declare scope text;
begin
  if (new.properties->>'source'='registered_card' or
      (new.name='claim_coupon' and new.properties ? 'coupon_id'))
    and not new.properties ? 'environment' and coalesce(new.properties->>'sample','false')='false' then
    select h.environment into scope from public.hommio_audience_household h
    where (h.customer_id,h.channel,h.sn)=(new.customer_id,new.channel,new.sn)
      and h.revoked_at is null and new.occurred_at>=h.eligible_since;
    if scope is not null then new.properties:=new.properties||jsonb_build_object('environment',scope); end if;
  end if;
  return new;
end
$$;
create trigger hommio_set_audience_event_environment before insert on public.hommio_event
  for each row execute function public.hommio_set_audience_event_environment();
revoke all on function public.hommio_set_audience_event_environment() from public,anon,authenticated;
grant execute on function public.hommio_set_audience_event_environment() to service_role;

create function public.hommio_audience_profiles(p_customer bigint,p_channel text)
returns table(household_id uuid,tags jsonb,segments text[],first_seen_at timestamptz,last_seen_at timestamptz,updated_at timestamptz)
language sql stable set search_path='' as $$
  with pool as materialized (
    select h.* from public.hommio_audience_household h
    join public.hommio_card c using(customer_id,sn)
    join public.hommio_box b on (b.customer_id,b.id)=(c.customer_id,c.box_id)
    join public.hommio_order_channel o on (o.customer_id,o.order_id,o.channel)=(b.customer_id,b.order_id,h.channel)
    where (h.customer_id,h.channel,h.environment)=(p_customer,p_channel,'production')
      and h.revoked_at is null and h.eligible_since<=now()
  ), policy as (select * from public.hommio_audience_setting),
  events as materialized (
    select h.household_id,e.name,e.occurred_at,p.title as product,p.product_type,p.product_types
    from pool h join public.hommio_event e using(customer_id,channel,sn)
    left join public.hommio_product p on (p.customer_id,p.channel)=(h.customer_id,h.channel)
      and e.properties->>'product_id' in (p.id::text,p.external_id)
      and p.status is distinct from 'draft' and p.status is distinct from 'archived'
    where e.occurred_at between h.eligible_since and now()
      and e.name in ('open_card','recommendation_click','community_product_click','outbound_jump','claim_coupon')
      and coalesce(e.properties->>'sample','false')='false'
      and e.properties->>'environment'='production'
      and coalesce(e.properties->>'demo','false')='false'
  ), behavior as (
    select e.household_id,min(occurred_at) filter(where name='open_card') as first_open,
      max(occurred_at) filter(where name='open_card') as last_open,max(occurred_at) as updated_at,
      count(*) filter(where name='open_card' and occurred_at>=now()-make_interval(days=>policy.behavior_days)) as opens,
      sum(case when name='outbound_jump' then 2 else 1 end) filter(
        where product is not null and name in ('recommendation_click','community_product_click','outbound_jump')
          and occurred_at>=now()-make_interval(days=>policy.intent_days)) as intent,
      count(*) filter(where name='claim_coupon' and occurred_at>=now()-make_interval(days=>policy.behavior_days)) as claims
    from events e cross join policy group by e.household_id
  ), repeated_products as (
    select household_id,product from events cross join policy
    where product is not null and name in ('recommendation_click','community_product_click')
      and occurred_at>=now()-make_interval(days=>policy.behavior_days)
    group by household_id,product having count(*)>=2
  ), list_actions as (
    select h.household_id,max(o.created_at) as latest
    from pool h join public.hommio_list_operation o using(customer_id,sn)
    cross join policy
    where o.created_at>=greatest(h.eligible_since,now()-make_interval(days=>policy.behavior_days))
      and o.created_at<=now() and o.request->>1='add'
    group by h.household_id,lower(btrim(o.request->>2)) having max(o.created_at)-min(o.created_at)>=interval '7 days'
  ), repeats as (
    select household_id,max(latest) as latest from list_actions group by household_id
  ), list_products as (
    select h.household_id,p.title as value,p.product_type,p.product_types,i.created_at
    from pool h join public.hommio_list_item i using(customer_id,sn)
    join public.hommio_product p on (p.customer_id,p.channel)=(h.customer_id,h.channel)
      and lower(btrim(i.label))=lower(btrim(p.title))
      and p.status is distinct from 'draft' and p.status is distinct from 'archived'
    where not i.purchased and i.created_at between h.eligible_since and now()
  ), product_signals as (
    select household_id,product as value,product_type,product_types,occurred_at as observed_at
    from events cross join policy
    where product is not null and name in ('recommendation_click','community_product_click','outbound_jump')
      and occurred_at>=now()-make_interval(days=>policy.behavior_days)
    union all
    select household_id,value,product_type,product_types,created_at from list_products
  ), content_signals as (
    select h.household_id,topic.label as value,s.saved_at
    from pool h join public.hommio_community_save s using(customer_id,sn)
    join public.hommio_visible_community_post p on (p.id,p.customer_id,p.channel)=(s.post_id,h.customer_id,h.channel)
    cross join lateral unnest(p.topics || case when p.source in ('product_review','amazon_review') then array['Product Reviews'] else '{}' end) entry(raw)
    join public.hommio_audience_filter f on f.id='content_interest'
    cross join lateral unnest(f.allowed_values) topic(label)
    cross join policy
    where lower(btrim(entry.raw))=lower(topic.label)
      and s.saved_at between greatest(h.eligible_since,now()-make_interval(days=>policy.behavior_days)) and now()
  ), evidence as (
    select h.household_id,e.filter_id,e.value,e.last_observed_at
    from pool h join public.hommio_audience_evidence e using(household_id)
    join public.hommio_audience_filter f on f.id=e.filter_id
    where e.environment='production' and e.revoked_at is null and e.confidence>=0.7
      and e.first_observed_at>=h.eligible_since and e.last_observed_at<=now() and e.expires_at>now()
      and (f.allowed_values is null or e.value=any(f.allowed_values))
    union all
    select household_id,'specific_product',value,observed_at from product_signals
    union all
    select household_id,'product_category',btrim(category),observed_at from product_signals
    cross join lateral unnest(array_append(product_types,product_type)) categories(category)
    where length(btrim(category)) between 1 and 160
    union all select household_id,'shopping_list_interest',value,created_at from list_products
    union all select household_id,'content_interest',value,saved_at from content_signals
    union all
    select household_id,'active_time',case
        when extract(hour from occurred_at at time zone 'UTC') between 5 and 11 then 'Morning'
        when extract(hour from occurred_at at time zone 'UTC') between 12 and 16 then 'Afternoon'
        when extract(hour from occurred_at at time zone 'UTC') between 17 and 21 then 'Evening' else 'Night' end,occurred_at
    from events cross join policy where name='open_card' and occurred_at>=now()-make_interval(days=>policy.behavior_days)
    union all
    select household_id,'engagement_level',case when last_open<now()-make_interval(days=>policy.inactive_days) then 'Dormant'
      when opens>=8 then 'Highly Active' when opens>=3 then 'Active' else 'Occasional' end,last_open
    from behavior cross join policy where last_open is not null
    union all
    select household_id,'purchase_intent',case when intent>=2 then 'High' else 'Medium' end,updated_at from behavior where intent>0
    union all
    select l.household_id,'purchase_intent','Medium',max(l.created_at)
    from list_products l cross join policy where l.created_at>=now()-make_interval(days=>policy.intent_days)
      and not exists (select from behavior b where b.household_id=l.household_id and b.intent>0)
    group by l.household_id
    union all
    select household_id,'coupon_engagement',case when claims>=3 then 'High' else 'Medium' end,updated_at from behavior where claims>0
  ), value_sets as (
    select e.household_id,e.filter_id,case when f.data_type in ('single','time','number','frequency','boolean')
      then to_jsonb((array_agg(e.value order by e.last_observed_at desc,e.value))[1:1])
      else to_jsonb(array_agg(distinct e.value order by e.value)) end as vals,max(e.last_observed_at) as refreshed
    from evidence e join public.hommio_audience_filter f on f.id=e.filter_id
    group by e.household_id,e.filter_id,f.data_type
  ), tags as (
    select v.household_id,jsonb_object_agg(v.filter_id,v.vals) as values,max(v.refreshed) as refreshed
    from value_sets v group by v.household_id
  )
  select h.household_id,coalesce(t.values,'{}'),array_remove(array[
    case when t.values->'purchase_intent' ? 'High' then 'high_intent' end,
    case when exists(select from repeated_products i where i.household_id=h.household_id) then 'product_enthusiasts' end,
    case when b.claims>0 then 'coupon_engaged' end,
    case when l.latest is not null or t.values ? 'replenishment_cycle' then 'replenishment_ready' end,
    case when b.first_open>=now()-make_interval(days=>policy.new_days) then 'new_households' end,
    case when b.last_open<now()-make_interval(days=>policy.inactive_days) then 'inactive_households' end
  ],null),b.first_open,b.last_open,greatest(t.refreshed,b.updated_at,l.latest)
  from pool h cross join policy left join behavior b using(household_id)
  left join repeats l using(household_id) left join tags t using(household_id)
$$;

create function public.hommio_audience_recommendations()
returns table(id text,name text,description text,criteria text) language sql immutable set search_path='' as $$
  values
    ('high_intent','High Purchase Intent','Reach households showing recent product interest.','Recent product interactions indicate high purchase intent.'),
    ('product_enthusiasts','Product Enthusiasts','Reach households that repeatedly interact with products.','Multiple recent catalog product interactions.'),
    ('coupon_engaged','Coupon Engaged','Reach households that have engaged with offers.','At least one recent recorded coupon claim.'),
    ('replenishment_ready','Replenishment Ready','Reach households with a replenishment signal.','A verified cycle or repeated list additions. List signals are predicted demand.'),
    ('new_households','New Households','Welcome households with a recent first visit.','First recorded card open within the new-household window.'),
    ('inactive_households','Inactive Households','Reconnect with households that previously opened a card.','Last recorded card open predates the inactivity window.')
$$;

create function public.hommio_audience_catalog(p_customer bigint,p_channel text)
returns jsonb language sql stable set search_path='' as $$
  with profiles as materialized (select * from public.hommio_audience_profiles(p_customer,p_channel)),
  observed as (
    select entry.key,count(*) as covered from profiles p cross join lateral jsonb_each(p.tags) entry group by entry.key
  ), vals as (
    select entry.key,jsonb_agg(distinct v.choice order by v.choice) as choices
    from profiles p cross join lateral jsonb_each(p.tags) entry
      cross join lateral jsonb_array_elements_text(entry.value) v(choice) group by entry.key
  ), available as (
    select f.id,f.label,f.category,f.operators,f.data_type as "dataType",coalesce(v.choices,'[]') as values,
      coalesce(o.covered,0) as covered,(o.covered>0) is true as available,
      case when o.covered>0 then 'Available' else f.missing_status end as status,
      case when o.covered is null then
        case f.missing_status when 'Requires Integration' then 'Connect a verified merchant data source.'
        else 'No eligible production households have current evidence for this filter.' end end as reason
    from public.hommio_audience_filter f left join observed o on o.key=f.id left join vals v on v.key=f.id
  ), recommended as (
    select r.*,count(*) as count,max(p.updated_at) as "lastUpdated"
    from profiles p join public.hommio_audience_recommendations() r on r.id=any(p.segments)
    group by r.id,r.name,r.description,r.criteria
  )
  select jsonb_build_object('filters',(select jsonb_agg(to_jsonb(a) order by a.category,a.label) from available a),
    'recommended',coalesce((select jsonb_agg(to_jsonb(r) order by r.name) from recommended r),'[]'),
    'eligible',(select count(*) from profiles),'lastUpdated',(select max(p.updated_at) from profiles p),
    'minimumPublish',(select minimum_publish from public.hommio_audience_setting))
$$;

create function public.hommio_audience_validate_expressions(p_expression jsonb)
returns void language plpgsql stable set search_path='' as $$
declare clause jsonb; rule jsonb; definition public.hommio_audience_filter;
begin
  if jsonb_typeof(p_expression) is distinct from 'array' or jsonb_array_length(p_expression)>8 then
    raise exception 'Use up to eight filter groups.' using errcode='22023';
  end if;
  for clause in select value from jsonb_array_elements(p_expression) loop
    if jsonb_typeof(clause) is distinct from 'array' or jsonb_array_length(clause) not between 1 and 12 then
      raise exception 'Complete every filter group.' using errcode='22023';
    end if;
    for rule in select value from jsonb_array_elements(clause) loop
      select * into definition from public.hommio_audience_filter where id=rule->>'filter';
      if not found or not coalesce(rule->>'operator'=any(definition.operators),false)
        or jsonb_typeof(rule->'values') is distinct from 'array' then
        raise exception 'Choose an attribute, operator and value for each filter.' using errcode='22023';
      end if;
      if jsonb_array_length(rule->'values') not between 1 and 20 or
        (rule->>'operator' in ('is','is_not','contains','not_contains','greater','less','at_least','at_most','within','before','after','true','false')
          and jsonb_array_length(rule->'values')<>1) or
        (rule->>'operator'='between' and jsonb_array_length(rule->'values')<>2) or
        exists(select from jsonb_array_elements(rule->'values') v where jsonb_typeof(v)<>'string'
          or length(btrim(v #>> '{}')) not between 1 and 160
          or (definition.allowed_values is not null and not (v #>> '{}')=any(definition.allowed_values))) then
        raise exception 'Choose valid values for each filter.' using errcode='22023';
      end if;
      if definition.data_type in ('number','frequency') and exists (
        select from jsonb_array_elements_text(rule->'values') v where v !~ '^-?[0-9]{1,15}([.][0-9]{1,8})?$'
      ) then raise exception 'Enter a valid number.' using errcode='22023'; end if;
      if definition.data_type='time' and (
        (rule->>'operator'='within' and coalesce(rule->'values'->>0,'') !~ '^[1-9][0-9]{0,3}$')
        or (rule->>'operator' in ('before','after') and not pg_input_is_valid(rule->'values'->>0,'timestamp with time zone'))
      ) then raise exception 'Enter a valid date or number of days.' using errcode='22023'; end if;
      if definition.data_type='boolean' and rule->'values'->>0 is distinct from rule->>'operator' then
        raise exception 'Choose a boolean value.' using errcode='22023';
      end if;
    end loop;
  end loop;
end
$$;

create function public.hommio_audience_rule_matches(p_tags jsonb,p_rule jsonb)
returns boolean language sql stable set search_path='' as $$
  with vals as (select p_tags->(p_rule->>'filter') as actual,p_rule->'values' as wanted)
  select coalesce(case when actual is null then false else case p_rule->>'operator'
    when 'is' then actual->>0=wanted->>0
    when 'is_not' then actual->>0<>wanted->>0
    when 'contains' then actual ? (wanted->>0)
    when 'not_contains' then not actual ? (wanted->>0)
    when 'any' then actual ?| array(select jsonb_array_elements_text(wanted))
    when 'all' then actual @> wanted
    when 'none' then not actual ?| array(select jsonb_array_elements_text(wanted))
    when 'greater' then (actual->>0)::numeric>(wanted->>0)::numeric
    when 'less' then (actual->>0)::numeric<(wanted->>0)::numeric
    when 'between' then (actual->>0)::numeric between (wanted->>0)::numeric and (wanted->>1)::numeric
    when 'at_least' then (actual->>0)::numeric>=(wanted->>0)::numeric
    when 'at_most' then (actual->>0)::numeric<=(wanted->>0)::numeric
    when 'before' then (actual->>0)::timestamptz<(wanted->>0)::timestamptz
    when 'after' then (actual->>0)::timestamptz>(wanted->>0)::timestamptz
    when 'within' then (actual->>0)::timestamptz between now()-make_interval(days=>(wanted->>0)::integer) and now()
    when 'true' then actual->>0='true'
    when 'false' then actual->>0='false'
    else false end end,false) from vals
$$;

create function public.hommio_audience_expression_matches(p_tags jsonb,p_expression jsonb)
returns boolean language sql stable set search_path='' as $$
  select exists(select from jsonb_array_elements(p_expression) clause
    where not exists(select from jsonb_array_elements(clause) rule
      where not public.hommio_audience_rule_matches(p_tags,rule)))
$$;

create function public.hommio_audience_validate_group(p_group jsonb)
returns void language plpgsql stable set search_path='' as $$
begin
  if jsonb_typeof(p_group) is distinct from 'object' or
    coalesce(length(btrim(p_group->>'name')),0) not between 1 and 100 or
    coalesce(p_group->>'type','') not in ('custom','recommended','remaining') then
    raise exception 'Give each audience group a name and type.' using errcode='22023';
  end if;
  perform public.hommio_audience_validate_expressions(p_group->'filters');
  perform public.hommio_audience_validate_expressions(p_group->'exclusions');
  if p_group->>'type'='custom' and jsonb_array_length(p_group->'filters')=0 then
    raise exception 'Add a filter to the custom audience.' using errcode='22023';
  end if;
  if p_group->>'type'<>'custom' and jsonb_array_length(p_group->'filters')<>0 then
    raise exception 'System audiences use their preset rules.' using errcode='22023';
  end if;
  if p_group->>'type'='recommended' and not exists(
    select from public.hommio_audience_recommendations() r where r.id=p_group->>'recommendation'
  ) then raise exception 'Choose a recommended audience.' using errcode='22023'; end if;
end
$$;

-- The internal result includes opaque household IDs. The brand preview only reads its summary.
create function public.hommio_audience_evaluate(p_customer bigint,p_channel text,p_groups jsonb,p_include_members boolean)
returns jsonb language plpgsql stable set search_path='' as $$
declare group_to_validate jsonb;
begin
  if jsonb_typeof(p_groups) is distinct from 'array' or jsonb_array_length(p_groups)>20 then
    raise exception 'Use up to 20 audience groups.' using errcode='22023';
  end if;
  for group_to_validate in select value from jsonb_array_elements(p_groups) loop
    perform public.hommio_audience_validate_group(group_to_validate);
    if coalesce(group_to_validate->>'id','') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then
      raise exception 'An audience group is missing its ID.' using errcode='22023';
    end if;
  end loop;
  if exists(select from jsonb_array_elements(p_groups) g group by (g->>'id')::uuid having count(*)>1)
    or (select count(*) from jsonb_array_elements(p_groups) g where g->>'type'='remaining')>1 then
    raise exception 'Each group must be unique. Use at most one remaining-households group.' using errcode='22023';
  end if;

  return (
    with profiles as materialized (select * from public.hommio_audience_profiles(p_customer,p_channel)),
    groups as (
      select g,(g->>'id')::uuid as id,g->>'type' as type,
        row_number() over(order by (g->>'type'='remaining'),position) as priority
      from jsonb_array_elements(p_groups) with ordinality input(g,position)
    ), keys as (
      select distinct x.id,rule->>'filter' as key
      from groups x cross join lateral jsonb_array_elements((x.g->'filters') || (x.g->'exclusions')) clause
        cross join lateral jsonb_array_elements(clause) rule
    ), options as (
      select distinct entry.key,v.value
      from profiles p cross join lateral jsonb_each(p.tags) entry
        cross join lateral jsonb_array_elements_text(entry.value) v(value)
    ), invalid as (
      select distinct x.id
      from groups x cross join lateral jsonb_array_elements((x.g->'filters') || (x.g->'exclusions')) clause
        cross join lateral jsonb_array_elements(clause) rule
        join public.hommio_audience_filter f on f.id=rule->>'filter'
        cross join lateral jsonb_array_elements_text(rule->'values') v(value)
      where not exists(select from options o where o.key=f.id
        and (f.data_type in ('time','number','frequency','boolean') or o.value=v.value))
      union
      select x.id from groups x
      where (x.type='recommended' and not exists (select from profiles p where x.g->>'recommendation'=any(p.segments)))
        or (x.type='remaining' and not exists (select from profiles))
    ), matched as materialized (
      select p.household_id,x.id,x.priority,public.hommio_audience_expression_matches(p.tags,x.g->'exclusions') as excluded
      from profiles p cross join groups x
      where not exists(select from invalid i where i.id=x.id)
        and (x.type='recommended' and x.g->>'recommendation'=any(p.segments)
          or x.type='custom' and public.hommio_audience_expression_matches(p.tags,x.g->'filters'))
    ), remaining as (
      select p.household_id,x.id,x.priority,public.hommio_audience_expression_matches(p.tags,x.g->'exclusions') as excluded
      from profiles p cross join groups x where x.type='remaining'
        and not exists(select from invalid i where i.id=x.id)
        and not exists(select from matched m where m.household_id=p.household_id and not m.excluded)
    ), candidates as materialized (select * from matched union all select * from remaining),
    dedup as materialized (
      select distinct on (household_id) household_id,id from candidates where not excluded order by household_id,priority
    ), overlapping_households as (
      select household_id from candidates where not excluded group by household_id having count(*)>1
    ), counts as (
      select m.id,count(*) as matching,count(*) filter(where m.excluded) as excluded,
        count(*) filter(where not m.excluded and ov.household_id is not null) as overlapping
      from candidates m left join overlapping_households ov using(household_id) group by m.id
    ), coverage as (
      select x.id,count(*) filter(where not exists(select from keys a where a.id=x.id and not p.tags ? a.key)
        and (x.type<>'recommended' or x.g->>'recommendation'=any(p.segments))) as covered
      from groups x cross join profiles p group by x.id
    ), allocated as (
      select id,count(*) as total from dedup group by id
    ), group_summary as (
      select x.id,x.priority,coalesce(c.matching,0) as matching,coalesce(c.excluded,0) as excluded,
        coalesce(c.overlapping,0) as overlapping,coalesce(a.total,0) as final,coalesce(v.covered,0) as covered,
        case when i.id is not null then 'Not enough data to calculate this audience. Refresh the available filters.' end as error
      from groups x left join counts c using(id) left join allocated a using(id) left join coverage v using(id) left join invalid i using(id)
    )
    select jsonb_build_object(
      'summary',jsonb_build_object(
        'groups',coalesce((select jsonb_agg(to_jsonb(g) order by g.priority) from group_summary g),'[]'),
        'matching',(select count(*) from candidates),
        'unique',(select count(*) from dedup),
        'overlapping',(select count(*) from overlapping_households),
        'excluded',(select count(distinct household_id) from candidates where excluded),
        'eligible',(select count(*) from profiles),
        'lastUpdated',(select max(updated_at) from profiles),
        'previewedAt',now(),
        'minimumPublish',(select minimum_publish from public.hommio_audience_setting)
      ),
      'members',case when p_include_members then coalesce((select jsonb_agg(to_jsonb(d)) from dedup d),'[]') end
    )
  );
end
$$;

create function public.hommio_audience_preview(p_customer bigint,p_channel text,p_groups jsonb)
returns jsonb language sql stable set search_path='' as $$
  select public.hommio_audience_evaluate(p_customer,p_channel,p_groups,false)->'summary'
$$;

create function public.hommio_audience_templates(p_customer bigint,p_channel text)
returns jsonb language sql stable set search_path='' as $$
  select coalesce(jsonb_agg(to_jsonb(s)-'customer_id'-'channel' order by s.updated_at desc,s.id),'[]')
  from public.hommio_saved_audience s where (s.customer_id,s.channel)=(p_customer,p_channel)
$$;

create function public.hommio_audience_save_template(p_customer bigint,p_channel text,p_template jsonb)
returns jsonb language plpgsql set search_path='' as $$
declare item public.hommio_saved_audience; target uuid; template_rules jsonb; label text;
begin
  label:=btrim(p_template->>'name');
  template_rules:=jsonb_build_object('name',label,'type',p_template->'type','recommendation',p_template->'recommendation',
    'filters',p_template->'filters','exclusions',p_template->'exclusions');
  perform public.hommio_audience_validate_group(template_rules);
  target:=nullif(p_template->>'id','')::uuid;
  if target is null then
    insert into public.hommio_saved_audience(customer_id,channel,name,description,rules)
      values(p_customer,p_channel,label,coalesce(p_template->>'description',''),template_rules) returning * into item;
  else
    update public.hommio_saved_audience set name=label,description=coalesce(p_template->>'description',''),rules=template_rules,updated_at=now()
      where (id,customer_id,channel)=(target,p_customer,p_channel)
        and updated_at is not distinct from (p_template->>'updatedAt')::timestamptz returning * into item;
    if not found then raise exception 'This saved audience changed. Reload and try again.' using errcode='55000'; end if;
  end if;
  return to_jsonb(item)-'customer_id'-'channel';
end
$$;

create function public.hommio_audience_coupons(p_customer bigint,p_channel text,p_at timestamptz)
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

create function public.hommio_audience_review(p_customer bigint,p_channel text,p_data jsonb,p_include_members boolean)
returns jsonb language plpgsql stable set search_path='' as $$
declare evaluated jsonb; row jsonb; exp jsonb; report jsonb; faults text[]:='{}'; name text; at_time timestamptz;
begin
  evaluated:=public.hommio_audience_evaluate(p_customer,p_channel,p_data->'audienceGroups',p_include_members);
  report:=evaluated->'summary';
  at_time:=greatest(now(),nullif(p_data->>'startsAt','')::timestamptz);
  if jsonb_array_length(report->'groups')=0 then faults:=array_append(faults,'Confirm at least one audience group.'); end if;
  for row in select value from jsonb_array_elements(p_data->'audienceGroups') loop
    name:=row->>'name';
    if exists(select from jsonb_array_elements(report->'groups') g where g->>'id'=row->>'id'
      and ((g->>'error') is not null or (g->>'final')::integer<(report->>'minimumPublish')::integer)) then
      faults:=array_append(faults,name||' needs at least '||(report->>'minimumPublish')||' eligible households after exclusions and priority.');
    end if;
    exp:=row->'experience';
    if jsonb_typeof(exp) is distinct from 'object' or coalesce(exp->>'destinationType','') not in ('activity','product')
      or coalesce(length(btrim(exp->>'title')),0)>100 or coalesce(length(exp->>'detail'),0)>120
      or (exp->>'destinationType'='activity' and coalesce(exp->>'url','') !~* '^https://[^/?#[:space:]@]+([/?#]|$)')
      or (exp->>'destinationType'='product' and not exists (
        select from public.hommio_product p where (p.id::text,p.customer_id,p.channel)=(exp->>'productId',p_customer,p_channel)
          and p.status is distinct from 'draft' and p.status is distinct from 'archived'
          and p.url ~* '^https://[^/?#[:space:]@]+([/?#]|$)')) then
      faults:=array_append(faults,name||' needs an available experience destination.');
    end if;
    if nullif(exp->>'couponId','') is not null then
      if not exists (
        select from public.hommio_audience_coupons(p_customer,p_channel,at_time) c where c.id::text=exp->>'couponId'
      ) then faults:=array_append(faults,name||' has an unavailable coupon.');
      elsif p_channel='amazon' and not exists (
        select from public.hommio_product p join public.hommio_coupon_asin a on upper(a.asin)=upper(p.asin)
        where (p.id::text,p.customer_id,p.channel)=(exp->>'productId',p_customer,p_channel)
          and a.coupon_id::text=exp->>'couponId' and exp->>'destinationType'='product'
      ) then faults:=array_append(faults,name||' must link to a product eligible for its Amazon coupon.');
      end if;
    end if;
  end loop;
  return evaluated||jsonb_build_object('issues',to_jsonb(faults));
end
$$;

create function public.hommio_audience_review_summary(p_customer bigint,p_channel text,p_data jsonb)
returns jsonb language sql stable set search_path='' as $$
  select public.hommio_audience_review(p_customer,p_channel,p_data,false)-'members'
$$;

create function public.hommio_audience_banner(p_base jsonb,p_experience jsonb,p_name text)
returns jsonb language sql immutable set search_path='' as $$
  select p_base || jsonb_build_object(
    'destinationType',p_experience->>'destinationType',
    'productId',case when p_experience->>'destinationType'='product' then p_experience->>'productId' end,
    'url',case when p_experience->>'destinationType'='activity' then p_experience->>'url' end,
    'title',coalesce(nullif(btrim(p_experience->>'title'),''),p_name),
    'detail',nullif(btrim(p_experience->>'detail'),''),
    'detailCaption',p_experience->>'couponCaption')
$$;

create function public.hommio_change_group_campaign(p_customer bigint,p_channel text,p_action text,p_id uuid,p_revision integer,p_data jsonb)
returns jsonb language plpgsql set search_path='' as $$
declare changed jsonb; evaluated jsonb; target uuid; prior public.hommio_campaign; groups jsonb; first_experience jsonb;
begin
  if p_action not in ('draft','publish') or p_data->>'audienceMode' is distinct from 'groups'
    or jsonb_typeof(p_data->'audienceGroups') is distinct from 'array' or jsonb_array_length(p_data->'audienceGroups')>20 then
    raise exception 'Check the audience group configuration.' using errcode='22023';
  end if;
  if p_action='draft' then
    return public.hommio_change_campaign(p_customer,p_channel,p_action,p_id,p_revision,p_data);
  end if;

  perform pg_advisory_xact_lock(hashtextextended('hommio_campaign:'||p_customer::text,0));
  if p_id is null then
    select * into prior from public.hommio_campaign
    where (customer_id,channel,creation_key)=(p_customer,p_channel,(p_data->>'creationKey')::uuid);
    if found then return jsonb_build_object('id',prior.id,'status',prior.status,'revision',prior.revision); end if;
  end if;

  evaluated:=public.hommio_audience_review(p_customer,p_channel,p_data,true);
  if jsonb_array_length(evaluated->'issues')>0 then
    raise exception '%', (select string_agg(value,' ') from jsonb_array_elements_text(evaluated->'issues')) using errcode='22023';
  end if;
  select jsonb_agg(item||jsonb_build_object('experience',(item->'experience')||jsonb_build_object(
    'productTitle',p.title,'couponTitle',c.title)) order by position)
  into groups
  from jsonb_array_elements(p_data->'audienceGroups') with ordinality input(item,position)
  left join public.hommio_product p on (p.id::text,p.customer_id,p.channel)=(item->'experience'->>'productId',p_customer,p_channel)
  left join public.hommio_coupon c on (c.id::text,c.customer_id,c.channel)=(item->'experience'->>'couponId',p_customer,p_channel);
  first_experience:=groups->0->'experience';
  changed:=public.hommio_change_campaign(p_customer,p_channel,p_action,p_id,p_revision,
    p_data||jsonb_build_object('audienceMode','all','audience','[]'::jsonb,'surveyReward',null,
      'banner',public.hommio_audience_banner(p_data->'banner',first_experience,p_data->>'name')));
  target:=(changed->>'id')::uuid;
  delete from public.hommio_audience_assignment where campaign_id=target;
  insert into public.hommio_audience_assignment(campaign_id,household_id,customer_id,channel,group_id)
  select target,household_id,p_customer,p_channel,id
  from jsonb_to_recordset(evaluated->'members') m(household_id uuid,id uuid);
  update public.hommio_campaign set audience_groups=groups,audience_summary=evaluated->'summary' where id=target
  returning revision into p_revision;
  return changed||jsonb_build_object('revision',p_revision);
end
$$;

create function public.hommio_audience_memberships(p_customer bigint,p_channel text,p_sn text)
returns table(campaign_id uuid,group_id uuid,experience jsonb)
language sql stable set search_path='' as $$
  select k.id,a.group_id,(g->'experience')||jsonb_build_object('couponCaption',case when p_channel='amazon'
      and exists(select from public.hommio_coupon c
        where (c.id::text,c.customer_id,c.channel)=(g->'experience'->>'couponId',p_customer,p_channel)
          and c.source='amazon' and lower(c.status)='active' and (c.starts_at is null or c.starts_at<=now())
          and (c.ends_at is null or c.ends_at>now()))
      then g->'experience'->>'couponTitle' end)
  from public.hommio_audience_household h
  join public.hommio_audience_assignment a using(household_id,customer_id,channel)
  join public.hommio_campaign k on (k.id,k.customer_id,k.channel)=(a.campaign_id,a.customer_id,a.channel)
  cross join lateral jsonb_array_elements(k.audience_groups) g
  where (h.customer_id,h.channel,h.sn)=(p_customer,p_channel,p_sn) and h.environment='production'
    and h.revoked_at is null and h.eligible_since<=(k.audience_summary->>'previewedAt')::timestamptz
    and k.status='published' and now() between k.starts_at and k.ends_at and (g->>'id')::uuid=a.group_id
$$;

create function public.hommio_audience_preview_card(p_customer bigint,p_channel text,p_sn text,p_groups jsonb)
returns jsonb language sql stable set search_path='' as $$
  select g->'experience'
  from jsonb_to_recordset(public.hommio_audience_evaluate(p_customer,p_channel,p_groups,true)->'members') m(household_id uuid,id uuid)
  join public.hommio_audience_household h using(household_id)
  cross join lateral jsonb_array_elements(p_groups) g
  where (h.customer_id,h.channel,h.sn)=(p_customer,p_channel,p_sn) and (g->>'id')::uuid=m.id
$$;

create or replace function public.hommio_campaign_v11_list(p_customer bigint,p_channel text)
returns jsonb language sql stable set search_path = '' as $$
  with campaigns as (
    select k.id,k.name,k.description,k.priority,k.status,k.revision,k.updated_at,k.starts_at,k.ends_at,k.draft_payload,k.audience_groups,k.audience_summary,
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
    'blocks',blocks,'audienceGroups',audience_groups,'audienceSummary',audience_summary) order by updated_at desc nulls last,starts_at desc,id),'[]'::jsonb)
  from campaigns
$$;
create or replace function public.hommio_campaign_v11_counts(p_customer bigint,p_channel text)
returns jsonb language sql stable set search_path = '' as $$
  with campaign_rules as (
    select k.id, case when k.status='draft' then k.draft_payload->'audience' else (
      select coalesce(jsonb_agg(jsonb_build_object('kind',r.kind,'boxId',r.box_id,
        'dimensionKey',r.dimension_key,'value',r.value,'operator',r.operator)),'[]'::jsonb)
      from public.hommio_audience_rule r where (r.customer_id,r.owner_type,r.owner_id)=(k.customer_id,'campaign',k.id)
    ) end as rules,k.status,k.draft_payload->>'audienceMode' as mode
    from public.hommio_campaign k where (k.customer_id,k.channel)=(p_customer,p_channel) and k.audience_groups is null and
      (k.status<>'draft' or k.draft_payload->>'audienceMode' is distinct from 'groups')
  ), cards as (
    select c.sn,c.box_id
    from public.hommio_card c join public.hommio_box b on (c.customer_id,c.box_id)=(b.customer_id,b.id)
    join public.hommio_order_channel o on (b.customer_id,b.order_id)=(o.customer_id,o.order_id)
    where c.customer_id=p_customer and o.channel=p_channel
  )
  select coalesce(jsonb_object_agg(k.id,(select count(*) from cards c
    where public.hommio_campaign_v11_matches(p_customer,p_channel,c.sn,c.box_id,k.rules))),'{}'::jsonb)
  from campaign_rules k
  where jsonb_typeof(k.rules)='array' and (k.status<>'draft' or k.mode='all' or jsonb_array_length(k.rules)>0)
$$;

create or replace function public.hommio_home(p_sn text) returns jsonb language sql stable set search_path='' as $$
with ctx as (select * from public.hommio_card_context(p_sn)),
memberships as materialized (
 select m.* from ctx c cross join lateral public.hommio_audience_memberships(c.customer_id,c.channel,c.sn) m
),
eligible as (
 select k.*,m.experience from ctx c join public.hommio_campaign k using(customer_id,channel)
 left join memberships m on m.campaign_id=k.id
 where k.status='published' and now() between k.starts_at and k.ends_at
 and (m.campaign_id is not null or (k.audience_groups is null
 and (not exists(select from public.hommio_audience_rule r where r.customer_id=c.customer_id and r.owner_type='campaign' and r.owner_id=k.id and r.kind='batch')
 or exists(select from public.hommio_audience_rule r where r.customer_id=c.customer_id and r.owner_type='campaign' and r.owner_id=k.id and r.kind='batch' and r.box_id=c.box_id))
 and not exists(select from public.hommio_audience_rule r where r.customer_id=c.customer_id and r.owner_type='campaign' and r.owner_id=k.id and r.kind='dimension' and not exists(
 select from public.hommio_dimension_value d join public.hommio_dimension_def f on f.key=d.dimension_key
 where d.customer_id=c.customer_id and d.sn=c.sn and d.dimension_key=r.dimension_key and lower(d.value)=lower(r.value)
 and f.filterable and f.requires='always' and c.channel=any(f.channels) and r.operator='eq' and f.key in ('shopping_ingredient','amazon_asin')))))),
campaign_banners as (
 select case when resolved.banner->>'destinationType'='product'
             then jsonb_set(resolved.banner,'{url}',to_jsonb(p.url),true)
             else resolved.banner end as payload,
        b.id,b.sort,k.priority,k.id as owner
 from eligible k
 join public.hommio_content_block b on b.customer_id=k.customer_id and b.owner_type='campaign'
   and b.owner_id=k.id and b.block_type='hero'
 cross join lateral (select case when k.experience is null then b.payload
   else public.hommio_audience_banner(b.payload,k.experience,k.name) end as banner) resolved
 left join public.hommio_product p on resolved.banner->>'destinationType'='product'
   and (p.id,p.customer_id,p.channel)=(case when resolved.banner->>'productId' ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
        then (resolved.banner->>'productId')::uuid end,k.customer_id,k.channel)
   and p.status is distinct from 'draft' and p.status is distinct from 'archived'
   and p.url ~* '^https://[^/?#[:space:]@]+([/?#]|$)'
 where resolved.banner->>'destinationType' is distinct from 'product' or p.id is not null
),
banners as (
 select * from campaign_banners
 union all
 select b.payload,b.id,b.sort,0,h.id from ctx c join public.hommio_channel_content h using(customer_id,channel)
 join public.hommio_content_block b on b.customer_id=c.customer_id and b.owner_type='default'
   and b.owner_id=h.id and b.block_type='hero' where not exists(select from campaign_banners)
),
products as (
 select p.id,p.title,p.url,p.image_url,p.price,i.position from ctx c join public.hommio_product_list_item i using(customer_id,channel)
 join public.hommio_product p on p.id=i.product_id where p.status is distinct from 'archived' and p.status is distinct from 'draft')
select jsonb_build_object('brand',c.brand,'channel',c.channel,'sn',c.sn,
 'banners',coalesce((select jsonb_agg(payload order by priority desc,owner,sort,id) from banners),'[]'::jsonb),
 'products',coalesce((select jsonb_agg(jsonb_build_object('id',id,'title',title,'url',url,'imageUrl',image_url,'price',price) order by position) from products),'[]'::jsonb),
 'campaignIds',coalesce((select jsonb_agg(owner order by priority desc,owner) from campaign_banners),'[]'::jsonb),
 'tag',(select tag from public.hommio_tracking t where (t.customer_id,t.channel)=(c.customer_id,c.channel)))
 from ctx c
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
    select from public.hommio_audience_memberships(ctx.customer_id,ctx.channel,ctx.sn) m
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


revoke all on function public.hommio_audience_profiles(bigint,text),public.hommio_audience_recommendations(),
  public.hommio_audience_catalog(bigint,text),public.hommio_audience_validate_expressions(jsonb),
  public.hommio_audience_rule_matches(jsonb,jsonb),public.hommio_audience_expression_matches(jsonb,jsonb),
  public.hommio_audience_validate_group(jsonb),public.hommio_audience_evaluate(bigint,text,jsonb,boolean),
  public.hommio_audience_preview(bigint,text,jsonb),public.hommio_audience_templates(bigint,text),
  public.hommio_audience_save_template(bigint,text,jsonb), public.hommio_audience_coupons(bigint,text,timestamptz),
  public.hommio_audience_review(bigint,text,jsonb,boolean),public.hommio_audience_review_summary(bigint,text,jsonb),
  public.hommio_audience_banner(jsonb,jsonb,text),public.hommio_change_group_campaign(bigint,text,text,uuid,integer,jsonb),
  public.hommio_audience_memberships(bigint,text,text),public.hommio_audience_preview_card(bigint,text,text,jsonb)
  from public,anon,authenticated;
grant execute on function public.hommio_audience_profiles(bigint,text),public.hommio_audience_recommendations(),
  public.hommio_audience_catalog(bigint,text),public.hommio_audience_validate_expressions(jsonb),
  public.hommio_audience_rule_matches(jsonb,jsonb),public.hommio_audience_expression_matches(jsonb,jsonb),
  public.hommio_audience_validate_group(jsonb),public.hommio_audience_evaluate(bigint,text,jsonb,boolean),
  public.hommio_audience_preview(bigint,text,jsonb),public.hommio_audience_templates(bigint,text),
  public.hommio_audience_save_template(bigint,text,jsonb), public.hommio_audience_coupons(bigint,text,timestamptz),
  public.hommio_audience_review(bigint,text,jsonb,boolean),public.hommio_audience_review_summary(bigint,text,jsonb),
  public.hommio_audience_banner(jsonb,jsonb,text),public.hommio_change_group_campaign(bigint,text,text,uuid,integer,jsonb),
  public.hommio_audience_memberships(bigint,text,text),public.hommio_audience_preview_card(bigint,text,text,jsonb)
  to service_role;
