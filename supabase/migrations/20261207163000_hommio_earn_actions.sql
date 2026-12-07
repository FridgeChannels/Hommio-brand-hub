-- A single calendar definition drives both progress reads and settlement.
create function public.hommio_monthly_open_unit(p_when timestamptz)
returns text language sql immutable set search_path='' as $$
  select case when p_when<'2027-01-01T00:00:00Z'::timestamptz then 'opens' else 'days' end
$$;

create function public.hommio_monthly_open_progress(p_customer bigint,p_sn text,p_shopper text,p_when timestamptz)
returns integer language sql stable set search_path='' as $$
  select count(*)::integer from (
    select distinct case when public.hommio_monthly_open_unit(p_when)='days'
      then (e.occurred_at at time zone 'UTC')::date::text else e.id::text end
    from public.hommio_event e where e.customer_id=p_customer and e.channel='dtc' and e.name='open_card'
      and coalesce(e.properties->>'sample','false')<>'true'
      and e.occurred_at>=date_trunc('month',p_when,'UTC') and e.occurred_at<=p_when
      and case when p_shopper is null then e.sn=p_sn else e.properties->>'toki_shopper'=p_shopper end
    limit 4
  ) qualifying
$$;

revoke all on function public.hommio_monthly_open_unit(timestamptz),
  public.hommio_monthly_open_progress(bigint,text,text,timestamptz) from public,anon,authenticated;
grant execute on function public.hommio_monthly_open_unit(timestamptz),
  public.hommio_monthly_open_progress(bigint,text,text,timestamptz) to service_role;

-- Attribute only checkouts from a verified shopper session and a published Shopify product.
insert into public.hommio_action_def(key,label) values('purchase_completed','Completed purchase')
on conflict(key) do nothing;

create table public.hommio_purchase_delivery (
  customer_id bigint not null references public.customer(id) on delete cascade,
  shop_domain text not null,
  paid_seen boolean not null default false,
  updated_seen boolean not null default false,
  primary key(customer_id,shop_domain)
);
alter table public.hommio_purchase_delivery enable row level security;
revoke all on public.hommio_purchase_delivery from public,anon,authenticated;
grant select,insert,update on public.hommio_purchase_delivery to service_role;

create function public.hommio_observe_purchase_delivery(p_customer bigint,p_shop text,p_topic text)
returns void language sql set search_path='' as $$
  insert into public.hommio_purchase_delivery as d values(p_customer,p_shop,p_topic='orders/paid',p_topic='orders/updated')
  on conflict(customer_id,shop_domain) do update set paid_seen=d.paid_seen or excluded.paid_seen,
    updated_seen=d.updated_seen or excluded.updated_seen where not d.paid_seen or not d.updated_seen
$$;

create function public.hommio_purchase_ready(p_customer bigint)
returns boolean language sql stable set search_path='' as $$
  select exists(select from public.customer_shopify_config s join public.hommio_purchase_delivery d
    on d.customer_id=s.customer_id and d.shop_domain=lower(s.shop_domain)
    where s.customer_id=p_customer and s.status='active' and d.paid_seen and d.updated_seen)
$$;
revoke all on function public.hommio_observe_purchase_delivery(bigint,text,text),public.hommio_purchase_ready(bigint)
  from public,anon,authenticated;
grant execute on function public.hommio_observe_purchase_delivery(bigint,text,text),public.hommio_purchase_ready(bigint) to service_role;

create table public.hommio_purchase_intent (
  id uuid primary key default gen_random_uuid(),
  customer_id bigint not null,
  sn text not null,
  shop_domain text not null,
  shopper text not null,
  product text not null,
  issued_at timestamptz not null default clock_timestamp(),
  expires_at timestamptz not null,
  order_id text,
  updated_at timestamptz,
  points integer not null default 0,
  reversed boolean not null default false,
  foreign key(customer_id,sn) references public.hommio_card(customer_id,sn) on delete cascade,
  unique(customer_id,shop_domain,order_id)
);
create index hommio_purchase_intent_card on public.hommio_purchase_intent(customer_id,sn,shopper,product,expires_at)
  where order_id is null;
alter table public.hommio_purchase_intent enable row level security;
revoke all on public.hommio_purchase_intent from public,anon,authenticated;
grant select,insert,update on public.hommio_purchase_intent to service_role;

create function public.hommio_purchase_offer(p_sn text,p_product uuid default null)
returns table(product_id uuid,product text,shop text)
language sql stable set search_path='' as $$
  select p.id,split_part(p.external_id,'/',5),lower(s.shop_domain)
  from public.hommio_card_context(p_sn) c
  join public.customer_shopify_config s on s.customer_id=c.customer_id and s.status='active'
  join public.hommio_product p on p.customer_id=c.customer_id and p.channel='dtc'
    and p.external_id ~ '^gid://shopify/Product/[1-9][0-9]{0,19}$'
    and starts_with(p.quikr_source,'https://'||lower(s.shop_domain)||'/')
    and p.status is distinct from 'draft' and p.status is distinct from 'archived'
    and (p_product is null or p.id=p_product)
  join lateral jsonb_array_elements(public.hommio_home(p_sn)->'products') shown on shown->>'id'=p.id::text
  where c.channel='dtc' and public.hommio_purchase_ready(c.customer_id) and not public.hommio_toki_program(c.customer_id,c.channel)
  order by p.id limit 1
$$;

create function public.hommio_create_purchase_intent(p_sn text,p_hash text,p_product uuid)
returns jsonb language plpgsql set search_path='' as $$
declare c record; offer record; shopper_id text; token uuid;
begin
  select * into c from public.hommio_card_context(p_sn) where channel='dtc';
  if not found or p_hash is null then return null; end if;
  if not exists(select from public.hommio_brand_action a join public.hommio_action_def d on d.key=a.action_key and d.active
    where a.customer_id=c.customer_id and a.action_key='purchase_completed' and a.enabled
      and a.points>0 and a.earning_points_published_at<=now()) then return null; end if;

  select * into offer from public.hommio_purchase_offer(p_sn,p_product);
  if not found then return null; end if;
  select s.shopify_customer_id into shopper_id from public.hommio_device_session s
    where s.customer_id=c.customer_id and s.sn=p_sn and lower(s.shop_domain)=offer.shop
      and s.token_hash=p_hash and s.expires_at>now();
  if shopper_id !~ '^[1-9][0-9]{0,19}$' or shopper_id is null then return null; end if;
  perform pg_advisory_xact_lock(hashtextextended(concat_ws(':','hommio-checkout',c.customer_id,p_sn,shopper_id),0));
  select id into token from public.hommio_purchase_intent i
    where i.customer_id=c.customer_id and i.sn=p_sn and i.shop_domain=offer.shop and i.shopper=shopper_id
      and i.product=offer.product and i.order_id is null and i.expires_at>now()+interval '15 minutes'
    order by i.expires_at desc limit 1;
  if token is null then
    insert into public.hommio_purchase_intent(customer_id,sn,shop_domain,shopper,product,expires_at)
      values(c.customer_id,p_sn,offer.shop,shopper_id,offer.product,now()+interval '24 hours') returning id into token;
  end if;
  return jsonb_build_object('token',token,'shop',offer.shop);
end $$;

create function public.hommio_settle_purchase_points(p_customer bigint,p_shop text,p_order text,p_shopper text,
  p_token uuid,p_paid boolean,p_cancelled boolean,p_updated timestamptz,p_products text[])
returns void language plpgsql set search_path='' as $$
declare intent public.hommio_purchase_intent%rowtype; rule public.hommio_brand_action%rowtype;
  affected uuid; awarded integer; earlier bigint;
begin
  if not exists(select from public.customer_shopify_config s where s.customer_id=p_customer and s.status='active'
    and lower(s.shop_domain)=p_shop) or public.hommio_toki_program(p_customer,'dtc') then return; end if;
  perform pg_advisory_xact_lock(hashtextextended(concat_ws(':','hommio-paid-order',p_customer,p_shop,p_order),0));
  if exists(select from public.hommio_purchase_intent where customer_id=p_customer and shop_domain=p_shop
    and order_id=p_order and id<>p_token) then return; end if;
  select * into intent from public.hommio_purchase_intent i where i.id=p_token and i.customer_id=p_customer
    and i.shop_domain=p_shop and i.shopper=p_shopper for update;
  if not found or intent.reversed or (intent.order_id is not null and intent.order_id<>p_order)
    or p_updated<intent.updated_at or p_updated<intent.issued_at-interval '5 seconds' then return; end if;

  if p_cancelled or ((not p_paid or intent.points>0) and p_products is not null and not(intent.product=any(p_products))) then
    update public.hommio_purchase_intent set order_id=p_order,updated_at=p_updated,reversed=true where id=intent.id;
    if intent.points>0 then
      insert into public.hommio_point_ledger(customer_id,sn,action_key,points,operation_id)
        values(p_customer,intent.sn,'purchase_completed',-intent.points,intent.id);
    end if;
    return;
  end if;
  if not p_paid or intent.order_id is not null or p_products is null or not(intent.product=any(p_products))
    or p_updated>intent.expires_at then return; end if;

  perform pg_advisory_xact_lock(hashtextextended(concat_ws(':','hommio-earn',p_customer,intent.sn,'purchase_completed'),0));
  select a.* into rule from public.hommio_brand_action a join public.hommio_action_def d on d.key=a.action_key and d.active
    where a.customer_id=p_customer and a.action_key='purchase_completed' and a.enabled
      and a.points>0 and a.earning_points_published_at<=intent.issued_at for share of a;
  if not found then return; end if;
  if not exists(select from public.hommio_card_context(intent.sn) where customer_id=p_customer and channel='dtc') then return; end if;
  if rule.max_completions_per_day is not null and (select count(*) from public.hommio_point_ledger l
    where l.customer_id=p_customer and l.sn=intent.sn and l.action_key='purchase_completed' and l.points>0
      and date_trunc('day',l.created_at,'UTC')=date_trunc('day',p_updated,'UTC'))>=rule.max_completions_per_day then return; end if;
  awarded := rule.points;
  if rule.max_points is not null then
    select coalesce(sum(l.points),0) into earlier from public.hommio_point_ledger l
      where l.customer_id=p_customer and l.sn=intent.sn and l.action_key='purchase_completed' and l.points>0;
    awarded := greatest(0,least(awarded,rule.max_points::bigint-earlier));
  end if;
  if awarded=0 then return; end if;
  update public.hommio_purchase_intent set order_id=p_order,updated_at=p_updated,points=awarded
    where id=intent.id returning id into affected;
  insert into public.hommio_point_ledger(customer_id,sn,action_key,points,created_at,operation_id)
    values(p_customer,intent.sn,'purchase_completed',awarded,p_updated,affected);
end $$;

revoke all on function public.hommio_purchase_offer(text,uuid),public.hommio_create_purchase_intent(text,text,uuid),
  public.hommio_settle_purchase_points(bigint,text,text,text,uuid,boolean,boolean,timestamptz,text[]) from public,anon,authenticated;
grant execute on function public.hommio_purchase_offer(text,uuid),public.hommio_create_purchase_intent(text,text,uuid),
  public.hommio_settle_purchase_points(bigint,text,text,text,uuid,boolean,boolean,timestamptz,text[]) to service_role;

create function public.hommio_toki_earning_shop(p_customer bigint)
returns text language sql stable set search_path='' as $$
  select i.toki_shop_domain from public.hommio_integration i
  join public.customer_shopify_config store on store.customer_id=i.customer_id
    and store.status='active' and lower(store.shop_domain)=i.toki_shop_domain
  where i.customer_id=p_customer and i.provider='toki' and i.status='ready'
    and not coalesce(i.toki_reauthorization_required,false)
$$;
revoke all on function public.hommio_toki_earning_shop(bigint) from public,anon,authenticated;
grant execute on function public.hommio_toki_earning_shop(bigint) to service_role;

-- Shopper progress is read only for the signed card session verified by the API.
create function public.hommio_card_earn_actions(p_sn text,p_hash text,p_shopper text)
returns jsonb language plpgsql stable set search_path='' as $$
declare
  card record;
  program text;
  shop text;
  identity jsonb;
  connected boolean;
  day_start timestamptz := date_trunc('day',now(),'UTC');
  month_start timestamptz := date_trunc('month',now(),'UTC');
  next_day timestamptz := day_start+interval '24 hours';
  next_month timestamptz := ((month_start at time zone 'UTC')+interval '1 month') at time zone 'UTC';
  tasks jsonb;
begin
  select * into card from public.hommio_card_context(p_sn) where channel='dtc';
  if not found then return null; end if;
  select provider into program from public.hommio_points_provider where customer_id=card.customer_id;
  program := coalesce(program,'hommio');

  if program='toki' then
    shop := public.hommio_toki_earning_shop(card.customer_id);
    if shop is null then
      return jsonb_build_object('provider',program,'state','unavailable','tasks','[]'::jsonb);
    end if;
    identity := public.hommio_toki_identity(card.customer_id,p_sn,p_hash);
    if identity is null then
      return jsonb_build_object('provider',program,'state','guest','tasks','[]'::jsonb);
    end if;
    if p_shopper is distinct from identity->>'shopper' then
      return jsonb_build_object('provider',program,'state','verify_member','customer',card.customer_id,'tasks','[]'::jsonb);
    end if;
    connected := true;
  else
    select exists(
      select from public.hommio_device_session s
      join public.customer_shopify_config store on store.customer_id=s.customer_id and store.status='active'
        and lower(store.shop_domain)=lower(s.shop_domain)
      where s.customer_id=card.customer_id and s.sn=p_sn and s.token_hash=p_hash and s.expires_at>now()
    ) into connected;
  end if;

  with rules as materialized (
    select a.action_key key,a.points,a.max_points,a.max_completions_per_day daily,
      program='toki' and (r.external_id is null or r.synced_version is distinct from r.version
        or r.sync_status is distinct from 'ready') syncing
    from public.hommio_brand_action a
    join public.hommio_action_def d on d.key=a.action_key and d.active
    left join public.hommio_toki_activity_rule r on program='toki' and r.customer_id=a.customer_id
      and r.shop_domain=shop and r.rule_key=a.action_key
    where a.customer_id=card.customer_id and a.enabled and a.points>0
      and coalesce(a.earning_points_published_at,a.shopping_points_published_at)<=now()
      and a.action_key in ('first_nfc_tap','monthly_nfc_goal','open_card','add_shopping_item','complete_recipe','connect_shopify','purchase_completed')
  ), awards as materialized (
    select l.action_key key,l.created_at occurred,l.points,coalesce(e.properties->>'earning_subject','') subject,'confirmed' state
    from rules r
    join public.hommio_point_ledger l on program='hommio' and l.customer_id=card.customer_id and l.sn=p_sn
      and l.action_key=r.key and l.points>0
    left join public.hommio_event e on e.id=l.operation_id
    union all
    select rule.rule_key,e.occurred_at,(e.rule_snapshot->>'points')::integer,e.subject,e.state
    from rules r
    join public.hommio_toki_activity_rule rule on program='toki' and rule.customer_id=card.customer_id
      and rule.shop_domain=shop and rule.rule_key=r.key
    join public.hommio_toki_activity_event e on e.rule_id=rule.id and e.shopper=p_shopper
      and e.state in ('confirmed','queued','verify','pending_provider')
  ), award_summary as (
    select key,count(*) filter(where occurred>=day_start and state='confirmed') today,
      count(*) filter(where state='confirmed') earned,
      sum(points) filter(where state='confirmed') total,
      bool_or(state='confirmed' and occurred>=month_start) this_month,
      bool_or(state<>'confirmed' and (key not in ('open_card','monthly_nfc_goal')
        or occurred>=case when key='open_card' then day_start else month_start end)) pending
    from awards group by key
  ), available_recipe as (
    select exists(
      select from public.hommio_recipe_channel rc join public.hommio_recipe recipe on recipe.id=rc.recipe_id
      where rc.customer_id=card.customer_id and rc.channel='dtc' and rc.enabled
        and ((recipe.owner='brand' and recipe.customer_id=card.customer_id) or (recipe.owner='hommio' and recipe.customer_id is null))
        and not exists(select from awards a where a.key='complete_recipe' and a.subject=rc.recipe_id::text)
    ) ready
    where exists(select from rules where key='complete_recipe')
  ), purchase_offer as materialized (
    select offer.product_id from public.hommio_purchase_offer(p_sn) offer
    where exists(select from rules where key='purchase_completed')
  ), monthly as materialized (
    select public.hommio_monthly_open_progress(card.customer_id,p_sn,case when program='toki' then p_shopper end,now()) progress,
      public.hommio_monthly_open_unit(now()) unit,
      exists(select from public.hommio_event e where e.customer_id=card.customer_id and e.channel='dtc'
        and e.name='open_card' and e.occurred_at>=day_start and e.occurred_at<=now()
        and coalesce(e.properties->>'sample','false')<>'true'
        and case when program='toki' then e.properties->>'toki_shopper'=p_shopper else e.sn=p_sn end) opened_today
    where exists(select from rules where key='monthly_nfc_goal')
  ), calculated as (
    select r.key,
      least(r.points,greatest(0,coalesce(r.max_points-coalesce(a.total,0),r.points))) points,
      case
        when a.pending then 'pending'
        when r.key='purchase_completed' and not connected then 'needs_account'
        when r.syncing then 'syncing'
        when r.key='monthly_nfc_goal' and a.this_month then 'limited'
        when r.key in ('first_nfc_tap','connect_shopify') and a.earned>0 then 'completed'
        when r.key='complete_recipe' and not (select ready from available_recipe) then 'completed'
        when r.max_points is not null and a.total>=r.max_points then 'completed'
        when a.today>=coalesce(r.daily,case when r.key in ('open_card','add_shopping_item') then 1 end) then 'limited'
        else 'available'
      end state
    from rules r left join award_summary a using(key)
    where (r.key<>'first_nfc_tap' or a.earned>0 or a.pending or not exists(
      select from public.hommio_event e where e.customer_id=card.customer_id and e.channel='dtc'
        and e.name='open_card' and coalesce(e.properties->>'sample','false')<>'true'
        and case when program='toki' then e.properties->>'toki_shopper'=p_shopper else e.sn=p_sn end
    )) and (r.key<>'connect_shopify' or not connected or a.earned>0 or a.pending)
      and (r.key<>'purchase_completed' or exists(select from purchase_offer))
      and (r.key<>'complete_recipe' or (select ready from available_recipe) or a.earned>0 or a.pending)
  )
  select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('key',c.key,'state',c.state,'points',
    case when c.state in ('available','limited','needs_account') then c.points end,
    'productId',case when c.key='purchase_completed' then (select product_id from purchase_offer) end,
    'nextEligibleAt',case when c.state='limited' then case when c.key='monthly_nfc_goal' then next_month else next_day end
      when c.key='monthly_nfc_goal' and c.state='available' and (select unit='days' and opened_today and progress<4 from monthly) then next_day end,
    'progress',case when c.key='monthly_nfc_goal' then (select progress from monthly) end,
    'target',case when c.key='monthly_nfc_goal' then 4 end,
    'unit',case when c.key='monthly_nfc_goal' then (select unit from monthly) end))), '[]'::jsonb)
    into tasks from calculated c;
  return jsonb_build_object('provider',program,'state','ready','tasks',tasks);
end $$;

revoke all on function public.hommio_card_earn_actions(text,text,text) from public,anon,authenticated;
grant execute on function public.hommio_card_earn_actions(text,text,text) to service_role;

-- Published programs keep their wallet type through a supplier outage.
create or replace function public.hommio_toki_program(p_customer bigint,p_channel text) returns boolean
language sql stable set search_path='' as $$
  select p_channel='dtc' and exists(select from public.hommio_points_provider p
    where p.customer_id=p_customer and p.provider='toki')
$$;

create or replace function public.hommio_card_program_context(p_sn text)
returns table(customer_id bigint,sn text,box_id uuid,channel text,brand text,toki boolean,tier_targeted boolean)
language sql stable set search_path='' as $$
  select c.*, public.hommio_toki_program(c.customer_id,c.channel),
    c.channel='dtc' and exists(select from public.hommio_audience_rule r where r.customer_id=c.customer_id
      and r.owner_type='campaign' and r.dimension_key='membership_tier')
  from public.hommio_card_context(p_sn) c
$$;

create or replace function public.hommio_settle_activity_points()
returns trigger language plpgsql set search_path='' as $$
declare
  action text := case when new.name='recommendation_click' then 'click_recommended_product' else new.name end;
  rule public.hommio_brand_action%rowtype;
  subject text := '';
  home jsonb;
  awarded integer;
  used integer;
  prior_total bigint;
  day_start timestamptz := date_trunc('day',new.occurred_at,'UTC');
begin
  select a.* into rule from public.hommio_brand_action a join public.hommio_action_def d on d.key=a.action_key
    where a.customer_id=new.customer_id and a.action_key=action
      and a.enabled and a.earning_points_published_at is not null and d.active;
  if not found then return new; end if;

  -- Serialize eligible attempts for one card and action, including those arriving from multiple phones.
  perform pg_advisory_xact_lock(hashtextextended(concat_ws(':','hommio-earn',new.customer_id,new.sn,action),0));
  if not exists(select from public.hommio_card_context(new.sn) c
      where c.customer_id=new.customer_id and c.channel='dtc')
    or public.hommio_toki_program(new.customer_id,new.channel)
  then return new; end if;

  -- The tap trigger emits the first-tap event before ordinary scoring runs.
  if action='open_card' and exists(
    select from public.hommio_event earned
    where earned.customer_id=new.customer_id and earned.sn=new.sn and earned.channel=new.channel
      and earned.occurred_at=new.occurred_at and earned.name='first_nfc_tap'
      and earned.properties ? 'earning_action' and earned.properties->>'earning_action'='first_nfc_tap'
      and earned.properties->>'tap_event_id'=new.id::text
  ) then return new; end if;

  if action in ('purchase_cta_click','complete_recipe','connect_shopify','first_nfc_tap','monthly_nfc_goal') and new.occurred_at < rule.earning_points_published_at then
    return new;
  end if;

  if action in ('click_recommended_product','purchase_cta_click') then
    subject := new.properties->>'product_id';
    if subject is null or subject !~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then return new; end if;
    if not exists(select from public.hommio_product p where p.id=subject::uuid
        and p.customer_id=new.customer_id and p.channel='dtc' and p.status is distinct from 'draft'
        and p.status is distinct from 'archived' and p.url ~* '^https://[^/?#[:space:]@]+([/?#]|$)')
    then return new; end if;
    if action='click_recommended_product' then
      home := public.hommio_home(new.sn);
      if not exists(select from jsonb_array_elements(home->'products') p where p->>'id'=subject)
        and not exists(select from jsonb_array_elements(home->'banners') b
          where b->>'destinationType'='product' and b->>'productId'=subject)
      then return new; end if;
    end if;
  elsif action='monthly_nfc_goal' then
    subject := to_char(new.occurred_at at time zone 'UTC','YYYY-MM');
  elsif action='complete_recipe' then
    subject := new.properties->>'recipe_id';
    if subject is null then return new; end if;
  elsif action='claim_coupon' then
    -- The wallet inserts this event after finalizing the shared or unique code assignment.
    select a.assignment_id::text into subject from public.hommio_coupon c
      join public.hommio_card k on k.customer_id=c.customer_id and k.sn=new.sn
      join public.fc_coupon_assignment a on a.customer_id=c.customer_id
        and a.campaign_id=c.campaign_id and a.magnet_id=k.magnet_id
      where c.id::text=new.properties->>'coupon_id' and c.customer_id=new.customer_id and c.channel='dtc'
        and a.assignment_reason='hommio_points_unlock';
    if subject is null then return new; end if;
  end if;

  select count(*) into used from public.hommio_event e
    where e.customer_id=new.customer_id and e.sn=new.sn and e.properties ? 'earning_action'
      and e.properties->>'earning_action'=action and e.occurred_at>=day_start and e.occurred_at<day_start+interval '24 hours';
  if (action='open_card' and used>0) or used>=rule.max_completions_per_day then return new; end if;
  if action<>'open_card' and exists(select from public.hommio_event e
    where e.customer_id=new.customer_id and e.sn=new.sn and e.properties ? 'earning_action'
      and e.properties->>'earning_action'=action and e.properties->>'earning_subject'=subject
      and (action in ('claim_coupon','complete_recipe','connect_shopify','first_nfc_tap','monthly_nfc_goal')
        or (e.occurred_at>=day_start and e.occurred_at<day_start+interval '24 hours')))
  then return new; end if;

  awarded := coalesce(rule.points,0);
  if rule.max_points is not null then
    select coalesce(sum(l.points),0) into prior_total from public.hommio_point_ledger l
      where l.customer_id=new.customer_id and l.sn=new.sn and l.action_key=action;
    awarded := greatest(0,least(awarded,rule.max_points::bigint-prior_total));
  end if;
  if awarded>0 then
    insert into public.hommio_point_ledger(customer_id,sn,action_key,points,created_at,operation_id)
      values(new.customer_id,new.sn,action,awarded,new.occurred_at,new.id);
  end if;
  update public.hommio_event set properties=new.properties||jsonb_build_object(
    'earning_action',action,'earning_subject',subject,'points_awarded',awarded,'operation_id',new.id)
    where id=new.id;
  return new;
end;
$$;
revoke all on function public.hommio_settle_activity_points() from public,anon,authenticated;

create or replace function public.hommio_record_tap_earning_events()
returns trigger language plpgsql set search_path='' as $$
declare
  month_utc timestamp := date_trunc('month', new.occurred_at at time zone 'UTC');
  month_key text := to_char(month_utc,'YYYY-MM');
begin
  if not exists(select from public.hommio_brand_action a where a.customer_id=new.customer_id
      and a.action_key in ('first_nfc_tap','monthly_nfc_goal') and a.enabled
      and a.earning_points_published_at<=new.occurred_at)
    or not exists(select from public.hommio_card_context(new.sn) c
      where c.customer_id=new.customer_id and c.channel='dtc')
    or public.hommio_toki_program(new.customer_id,'dtc')
  then return new; end if;

  perform pg_advisory_xact_lock(hashtextextended(concat_ws(':','hommio-tap',new.customer_id,new.sn),0));

  insert into public.hommio_event(customer_id,sn,channel,name,occurred_at,properties)
  select new.customer_id,new.sn,'dtc',rules.action_key,new.occurred_at,
    jsonb_build_object('tap_event_id',new.id)
  from (values ('first_nfc_tap',''),('monthly_nfc_goal',month_key)) rules(action_key,subject)
  join public.hommio_brand_action a on a.customer_id=new.customer_id and a.action_key=rules.action_key
    and a.enabled and a.earning_points_published_at<=new.occurred_at
  join public.hommio_action_def d on d.key=a.action_key and d.active
  where not exists(select from public.hommio_event earned
    where earned.customer_id=new.customer_id and earned.sn=new.sn and earned.name=rules.action_key
      and earned.properties ? 'earning_action' and earned.properties->>'earning_action'=rules.action_key
      and earned.properties->>'earning_subject'=rules.subject)
    and case rules.action_key when 'first_nfc_tap' then
      not exists(select from public.hommio_event opened
        where opened.customer_id=new.customer_id and opened.sn=new.sn and opened.channel='dtc' and opened.name='open_card'
          and (opened.occurred_at,opened.id)<(new.occurred_at,new.id)
          and coalesce(opened.properties->>'sample','false')<>'true')
    else
      public.hommio_monthly_open_progress(new.customer_id,new.sn,null,new.occurred_at)=4
    end;
  return new;
end $$;

-- These low-cost events remain in analytics. Existing point ledger rows remain auditable.
update public.hommio_action_def set active=false
  where key in ('click_recommended_product','purchase_cta_click','claim_coupon');

create function public.hommio_earning_item_label(label text)
returns text language sql immutable set search_path='' as $$
  select lower(btrim(regexp_replace(label,'[[:space:]]+',' ','g')))
$$;
revoke all on function public.hommio_earning_item_label(text) from public,anon,authenticated;
grant execute on function public.hommio_earning_item_label(text) to service_role;

create or replace function public.hommio_settle_shopping_points()
returns trigger language plpgsql set search_path='' as $$
declare
  rule public.hommio_brand_action%rowtype;
  awarded integer := 0;
  prior_total bigint;
  day_start timestamptz := date_trunc('day',new.created_at,'UTC');
  managed_externally boolean;
begin
  if not exists(select from public.hommio_card_context(new.sn) c
      where c.customer_id=new.customer_id and c.channel='dtc') then return new; end if;
  select a.* into rule
    from public.hommio_brand_action a join public.hommio_action_def d on d.key=a.action_key
    where a.customer_id=new.customer_id and a.action_key='add_shopping_item' and a.enabled and d.active
      and a.shopping_points_published_at is not null;
  if not found then return new; end if;
  managed_externally := public.hommio_toki_program(new.customer_id,'dtc');

  if managed_externally then
    insert into public.hommio_action_report(customer_id,sn,action_key,reported_at)
    values(new.customer_id,new.sn,rule.action_key,new.created_at);
  elsif rule.points>0 and (select count(*) from public.hommio_point_ledger l
      where l.customer_id=new.customer_id and l.sn=new.sn and l.action_key='add_shopping_item'
        and l.created_at>=day_start and l.created_at<day_start+interval '24 hours')<coalesce(rule.max_completions_per_day,1)
    and not exists(select from public.hommio_list_operation op
      join public.hommio_point_ledger l using(customer_id,sn,operation_id)
      where op.customer_id=new.customer_id and op.sn=new.sn and op.request->>1='add'
        and l.action_key='add_shopping_item' and l.created_at>=day_start and l.created_at<day_start+interval '24 hours'
        and public.hommio_earning_item_label(op.request->>2)=public.hommio_earning_item_label(new.request->>2)) then
    if rule.max_points is null then awarded := rule.points;
    else
      select coalesce(sum(points),0) into prior_total from public.hommio_point_ledger
      where customer_id=new.customer_id and sn=new.sn and action_key=rule.action_key;
      awarded := greatest(0,least(rule.points,rule.max_points::bigint-prior_total));
    end if;
    if awarded>0 then
      insert into public.hommio_point_ledger(customer_id,sn,action_key,points,created_at,operation_id)
      values(new.customer_id,new.sn,rule.action_key,awarded,new.created_at,new.operation_id);
    end if;
  end if;

  insert into public.hommio_event(customer_id,sn,channel,name,occurred_at,properties)
  values(new.customer_id,new.sn,'dtc',rule.action_key,new.created_at,
    jsonb_build_object('operation_id',new.operation_id,'item_id',new.request->>0,'points_awarded',awarded));
  return new;
end;
$$;

create or replace function public.hommio_toki_reserve(p_customer bigint,p_shopper text,p_key text,p_op uuid,p_subject text)
returns integer language plpgsql set search_path='' as $$
declare daily_limit integer;
begin
 if not exists(select from public.hommio_action_def where key=p_key and active) then return 0; end if;
 if current_setting('hommio.toki_activity_delivery',true) is distinct from 'native' then
   return public.hommio_toki_legacy_reserve(p_customer,p_shopper,p_key,p_op,p_subject);
 end if;
 select coalesce((r.desired->>'daily')::integer,1) into daily_limit
 from public.hommio_toki_activity_rule r
 join public.hommio_integration i on i.customer_id=r.customer_id and i.provider='toki' and i.status='ready'
   and i.toki_shop_domain=r.shop_domain and not coalesce(i.toki_reauthorization_required,false)
 join public.hommio_brand_action a on a.customer_id=r.customer_id and a.action_key=r.rule_key and a.enabled and a.points>0
 where r.customer_id=p_customer and r.rule_key=p_key and r.desired->>'enabled'='true'
   and r.sync_status='ready' and r.synced_version=r.version and r.external_id is not null
   and coalesce(a.earning_points_published_at,a.shopping_points_published_at)<=now();
 if not found then return 0; end if;
 perform pg_advisory_xact_lock(hashtextextended(concat_ws(':','toki',p_customer,p_shopper,p_key),0));
 if exists(select from public.hommio_toki_action_once where customer_id=p_customer and shopper=p_shopper and action_key=p_key
   and subject=p_subject and (p_key in ('complete_recipe','connect_shopify','first_nfc_tap','monthly_nfc_goal')
     or (p_key='add_shopping_item' and created_at>=date_trunc('day',now(),'UTC')))) then return 0;end if;
 if p_key='add_shopping_item' and (select count(*) from public.hommio_toki_action_once
   where customer_id=p_customer and shopper=p_shopper and action_key=p_key
     and created_at>=date_trunc('day',now(),'UTC'))>=daily_limit then return 0;end if;
 insert into public.hommio_toki_action_once(customer_id,shopper,action_key,operation_id,subject) values(p_customer,p_shopper,p_key,p_op,p_subject)
  on conflict do nothing;
 return case when found then 1 else 0 end;
end $$;

create or replace function public.hommio_toki_card_action(p_sn text,p_hash text,p_shopper text,p_kind text,p_data jsonb)
returns jsonb language plpgsql set search_path='' as $$
declare c record; shopper text; op uuid; k text; subject text:=''; n int; fresh boolean:=false;
  earned int; keys text[]:='{}'; awards jsonb:='[]'; value jsonb:='{}'; home jsonb;
begin
  select * into c from public.hommio_card_program_context(p_sn) where toki;
  if not found then raise exception 'Toki program unavailable.' using errcode='55000'; end if;
  shopper:=public.hommio_toki_identity(c.customer_id,p_sn,p_hash)->>'shopper';
  if shopper is distinct from p_shopper then shopper:=null; end if;
  if p_kind='shopping' then
    op:=(p_data->>'operationId')::uuid;
    perform 1 from public.hommio_card where customer_id=c.customer_id and sn=p_sn for update;
    fresh:=not exists(select from public.hommio_list_operation where customer_id=c.customer_id and sn=p_sn and operation_id=op);
    perform public.hommio_edit_list(c.customer_id,p_sn,op,(p_data->>'id')::uuid,'add',p_data->>'label',null,null);
    subject:=public.hommio_earning_item_label(p_data->>'label');
    keys:=array['add_shopping_item'];
  elsif p_kind='recipe-read' then
    subject:=p_data->>'recipeId';op:=(p_data->>'attempt')::uuid;
    if shopper is not null and exists(select from public.hommio_recipe_channel rc
        join public.hommio_recipe r on r.id=rc.recipe_id and (r.customer_id=c.customer_id and r.owner='brand' or r.customer_id is null and r.owner='hommio')
        join public.hommio_brand_action a on a.customer_id=c.customer_id and a.action_key='complete_recipe' and a.enabled and a.earning_points_published_at is not null
        where rc.customer_id=c.customer_id and rc.channel='dtc' and rc.recipe_id=subject::uuid and rc.enabled) then
      if op is null and not exists(select from public.hommio_toki_action_once receipt where receipt.customer_id=c.customer_id
        and receipt.shopper=p_shopper and receipt.action_key='complete_recipe' and receipt.subject=p_data->>'recipeId') then
        op:=gen_random_uuid();
        insert into public.hommio_toki_recipe_attempt(customer_id,sn,shopper,recipe_id,token,started_at)
          values(c.customer_id,p_sn,p_shopper,subject::uuid,op,clock_timestamp())
          on conflict on constraint hommio_toki_recipe_attempt_pkey do update set token=excluded.token,started_at=excluded.started_at;
        value:=jsonb_build_object('attempt',op);
      elsif op is not null then
        delete from public.hommio_toki_recipe_attempt a where a.customer_id=c.customer_id and a.sn=p_sn and a.shopper=p_shopper
          and a.recipe_id=subject::uuid and a.token=op and clock_timestamp() between a.started_at+interval '5 seconds' and a.started_at+interval '15 minutes';
        fresh:=found;
        if fresh then
          insert into public.hommio_event(customer_id,sn,channel,name,occurred_at,properties)
            values(c.customer_id,p_sn,'dtc','complete_recipe',clock_timestamp(),jsonb_build_object('recipe_id',subject));
          value:=jsonb_build_object('completed',true);
        end if;
      end if;
    end if;
    keys:=array['complete_recipe'];
  elsif p_kind='connect_shopify' then
    -- Called only from the successful OAuth callback; the session row is verified above.
    fresh:=shopper is not null;op:=p_data->>'id'; keys:=array['connect_shopify'];
  elsif p_kind='events' and p_data->>'name' in ('open_card','recommendation_click','purchase_cta_click') then
    op:=(p_data->>'id')::uuid;
    if p_data->>'name'='open_card' and shopper is not null then
      perform pg_advisory_xact_lock(hashtextextended(concat_ws(':','toki-taps',c.customer_id,shopper),0));
    end if;
    insert into public.hommio_event(id,customer_id,sn,channel,name,occurred_at,properties)
      values(op,c.customer_id,p_sn,'dtc',p_data->>'name',clock_timestamp(),
        jsonb_strip_nulls(jsonb_build_object('product_id',p_data->'product_id','toki_shopper',shopper)))
      on conflict(id) do nothing;
    get diagnostics n=row_count;fresh:=n=1;value:=jsonb_build_object('recorded',true);
    if p_data->>'name'='open_card' then
      keys:=array['open_card'];
      if fresh and shopper is not null then
        if not exists(select from public.hommio_event e where e.customer_id=c.customer_id and e.name='open_card'
          and e.properties ? 'toki_shopper' and e.properties->>'toki_shopper'=shopper and e.id<>op)
          and exists(select from public.hommio_brand_action a join public.hommio_action_def d on d.key=a.action_key
            where a.customer_id=c.customer_id and a.action_key='first_nfc_tap'
              and a.enabled and d.active and a.earning_points_published_at is not null) then
          keys:=array['first_nfc_tap'];
        end if;
        if public.hommio_monthly_open_progress(c.customer_id,p_sn,shopper,clock_timestamp())=4 then
          keys:=array_append(keys,'monthly_nfc_goal');end if;
      end if;
    else
      subject:=p_data->>'product_id';
      if exists(select from public.hommio_product p where p.id::text=subject and p.customer_id=c.customer_id and p.channel='dtc'
        and p.status is distinct from 'draft' and p.status is distinct from 'archived' and p.url ~* '^https://[^/?#[:space:]@]+([/?#]|$)') then
        if p_data->>'name'='purchase_cta_click' then keys:=array['purchase_cta_click'];
        else
          home:=public.hommio_toki_storefront_home(p_sn,p_hash,p_data->>'memberTier');
          if exists(select from jsonb_array_elements(home->'products') product where product->>'id'=subject)
            or exists(select from jsonb_array_elements(home->'banners') banner where banner->>'productId'=subject) then
            keys:=array['click_recommended_product'];end if;
        end if;
      end if;
    end if;
  else raise exception 'Unknown loyalty action.' using errcode='22023'; end if;
  if fresh and shopper is not null then
    foreach k in array keys loop
      earned:=public.hommio_toki_reserve(c.customer_id,shopper,k,op,case when k='monthly_nfc_goal' then to_char(clock_timestamp() at time zone 'UTC','YYYY-MM') else coalesce(subject,'') end);
      if earned>0 then awards:=awards||jsonb_build_array(jsonb_build_object('key',k,'points',earned,'operation',op));end if;
    end loop;
  end if;
  return jsonb_build_object('result',value,'awards',awards);
end $$;

create or replace function public.hommio_publish_points(p_customer bigint,p_actions jsonb,p_thresholds jsonb)
returns integer language plpgsql set search_path='' as $$
declare
  rule jsonb;
  action text;
  expected jsonb;
  desired jsonb;
  saved jsonb;
  next_enabled boolean;
  next_points integer;
  next_daily integer;
  threshold_count integer := 0;
begin
  if jsonb_typeof(p_actions) is distinct from 'array' or jsonb_typeof(p_thresholds) is distinct from 'array' then
    raise exception 'Choose earning rules and coupon thresholds to publish.' using errcode='22023';
  end if;
  if jsonb_array_length(p_actions) not between 1 and 9
    or exists (select from jsonb_array_elements(p_actions) a group by a->>'key' having count(*)>1)
  then raise exception 'Choose different supported earning rules.' using errcode='22023'; end if;

  perform pg_advisory_xact_lock(hashtextextended('hommio-points:' || p_customer::text,0));
  if public.hommio_toki_program(p_customer,'dtc') then
    raise exception 'Points are managed by the connected loyalty provider.' using errcode='55000';
  end if;

  for rule in select a from jsonb_array_elements(p_actions) a order by a->>'key' loop
    action := rule->>'key';
    expected := rule->'expected';
    if action is null or action not in ('add_shopping_item','open_card','click_recommended_product','claim_coupon','purchase_cta_click','purchase_completed','complete_recipe','connect_shopify','first_nfc_tap','monthly_nfc_goal')
      or jsonb_typeof(rule->'enabled') is distinct from 'boolean'
      or coalesce(jsonb_typeof(rule->'points'),'missing') not in ('number','null')
      or coalesce(jsonb_typeof(rule->'maxCompletionsPerDay'),'missing') not in ('number','null')
      or jsonb_typeof(expected) is distinct from 'object'
    then raise exception 'Check the earning rule.' using errcode='22023'; end if;
    next_enabled := (rule->>'enabled')::boolean;
    next_points := (rule->>'points')::integer;
    next_daily := (rule->>'maxCompletionsPerDay')::integer;
    if action='purchase_completed' and next_enabled and not public.hommio_purchase_ready(p_customer) then
      raise exception 'Verify Shopify payment and order-update delivery before enabling purchase points.' using errcode='55000';
    end if;
    if (next_enabled and next_points is null) or next_points < 0 or next_daily < 1
      or (action in ('first_nfc_tap','monthly_nfc_goal') and next_daily is not null) then
      raise exception 'Check the earning rate and daily limit.' using errcode='22023';
    end if;
    if not exists(select from public.hommio_action_def where key=action and active) then
      raise exception 'This earning rule is no longer available.' using errcode='55000';
    end if;

    select jsonb_build_object('enabled',a.enabled,'points',a.points,'maxCompletionsPerDay',a.max_completions_per_day)
      into saved from public.hommio_brand_action a
      where a.customer_id=p_customer and a.action_key=action for update;
    saved := coalesce(saved,'{"enabled":false,"points":null,"maxCompletionsPerDay":null}'::jsonb);
    desired := jsonb_build_object('enabled',next_enabled,'points',next_points,'maxCompletionsPerDay',next_daily);
    if saved<>expected and saved<>desired then
      raise exception 'An earning rule changed. Refresh and try again.' using errcode='55000';
    end if;

    if saved<>desired then
      insert into public.hommio_brand_action as existing
        (customer_id,action_key,enabled,points,max_completions_per_day,shopping_points_published_at,earning_points_published_at)
      values(p_customer,action,next_enabled,next_points,next_daily,
        case when action='add_shopping_item' then now() end,case when action<>'add_shopping_item' then now() end)
      on conflict(customer_id,action_key) do update
        set enabled=excluded.enabled,points=excluded.points,max_completions_per_day=excluded.max_completions_per_day,
          shopping_points_published_at=coalesce(excluded.shopping_points_published_at,existing.shopping_points_published_at),
          earning_points_published_at=coalesce(excluded.earning_points_published_at,existing.earning_points_published_at);
    end if;
  end loop;
  if jsonb_array_length(p_thresholds)>0 then
    threshold_count := public.hommio_publish_point_thresholds(p_customer,p_thresholds);
  end if;
  return jsonb_array_length(p_actions)+threshold_count;
end;
$$;

create index hommio_toki_earn_event_by_member on public.hommio_toki_activity_event(rule_id,shopper,occurred_at)
  where state in ('confirmed','queued','verify','pending_provider');
create index hommio_toki_open_by_member on public.hommio_event(customer_id,(properties->>'toki_shopper'),occurred_at)
  where channel='dtc' and name='open_card' and coalesce(properties->>'sample','false')<>'true';

notify pgrst, 'reload schema';
