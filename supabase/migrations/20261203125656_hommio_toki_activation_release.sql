set local lock_timeout = '5s';
set local statement_timeout = '45s';
-- 20261203200000_hommio_toki_member_points.sql
-- The ready row selects the ledger; temporary provider failures never change it.
alter table public.hommio_integration add column toki_shop_domain text, add column toki_activity_ids text[];
-- A Toki action can be available before the equivalent local scoring migration ships.
alter table public.hommio_action_def add column if not exists toki_only boolean not null default false;
insert into public.hommio_action_def (key,label,toki_only) values
  ('purchase_cta_click','Purchase CTA Click',true),
  ('complete_recipe','Content Completion',true),
  ('connect_shopify','Shopify Integration',true),
  ('first_nfc_tap','First NFC Tap',true),
  ('monthly_nfc_goal','Tap at least 4 times per month',true)
on conflict (key) do nothing;

create function public.hommio_toki_bind(p_customer bigint, p_key text, p_activities text[]) returns void
language plpgsql set search_path='' as $$
declare previous public.hommio_integration%rowtype; shop text; ref text:='HOMMIO_TOKI_KEY_'||p_customer;
begin
  perform pg_advisory_xact_lock(hashtextextended('hommio-points:'||p_customer,0));
  select * into previous from public.hommio_integration where customer_id=p_customer and provider='toki' for update;
  select lower(shop_domain) into shop from public.customer_shopify_config where customer_id=p_customer and status='active';
  if shop is null or btrim(p_key)='' then raise exception 'An active Shopify store and Toki key are required.'; end if;
  if previous.status is distinct from 'ready' and (
      exists(select from public.hommio_point_ledger where customer_id=p_customer and sn not like 'sample-%')
      or exists(select from public.hommio_brand_action where customer_id=p_customer and enabled
       and coalesce(earning_points_published_at,shopping_points_published_at) is not null)
      or exists(select from public.hommio_coupon c join public.hommio_coupon_unlock u on c.id=u.coupon_id
        where c.customer_id=p_customer and c.channel='dtc' and c.source='shopify' and c.enabled and u.points>0 and c.external_id<>'shopify-welcome')
  ) then raise exception 'This brand has already activated Hommio points.' using errcode='55000'; end if;
  if previous.toki_shop_domain is not null and previous.toki_shop_domain<>shop then
    raise exception 'The linked Shopify store has changed.' using errcode='55000'; end if;
  -- Shared, globally unique Toki activity IDs identify the original program when rotating a key.
  if previous.secret_ref=ref and not (coalesce(previous.toki_activity_ids,'{}') && coalesce(p_activities,'{}')) then
    -- An empty, unused program has no activity anchor. Its first key rotation can still proceed.
    if (cardinality(coalesce(previous.toki_activity_ids,'{}'))>0
        or exists(select from public.hommio_event e where e.customer_id=p_customer and e.properties ? 'toki_shopper'))
       and public.fc_vault_resolve_secret(ref) is distinct from p_key then
      raise exception 'Could not verify the original Toki program for this replacement key.' using errcode='55000';
    end if;
  end if;
  perform public.fc_vault_store_secret(ref,p_key);
  insert into public.hommio_integration as i(customer_id,provider,status,secret_ref,checked_at,toki_shop_domain,toki_activity_ids)
    values(p_customer,'toki','ready',ref,now(),shop,p_activities)
    on conflict(customer_id,provider) do update set status='ready',secret_ref=excluded.secret_ref,checked_at=now(),
    toki_shop_domain=excluded.toki_shop_domain,toki_activity_ids=excluded.toki_activity_ids;
end $$;

create function public.hommio_toki_identity(p_customer bigint,p_sn text,p_hash text) returns jsonb
language sql stable set search_path='' as $$
  select jsonb_build_object('shopper',s.shopify_customer_id,'secretRef',i.secret_ref)
  from public.hommio_device_session s join public.hommio_integration i on i.customer_id=s.customer_id
  join public.customer_shopify_config store on store.customer_id=s.customer_id and store.status='active'
  where s.customer_id=p_customer and s.sn=p_sn and s.token_hash=p_hash and s.expires_at>now()
    and s.shop_domain=store.shop_domain and s.shop_domain=i.toki_shop_domain and i.provider='toki' and i.status='ready'
$$;

-- Add a program discriminator to the existing registered-card read without changing its SQL callers.
create function public.hommio_card_program_context(p_sn text)
returns table(customer_id bigint,sn text,box_id uuid,channel text,brand text,toki boolean,tier_targeted boolean)
language sql stable set search_path='' as $$
  select c.*, c.channel='dtc' and exists(select from public.hommio_integration i
    where i.customer_id=c.customer_id and i.provider='toki' and i.status='ready'),
    c.channel='dtc' and exists(select from public.hommio_audience_rule r where r.customer_id=c.customer_id
      and r.owner_type='campaign' and r.dimension_key='membership_tier')
  from public.hommio_card_context(p_sn) c
$$;

create table public.hommio_toki_action_once (
  customer_id bigint not null references public.customer(id), action_key text not null, operation_id uuid not null,
  shopper text not null, subject text not null, created_at timestamptz not null default clock_timestamp(),
  primary key(customer_id,action_key,operation_id)
);
create index hommio_toki_member_action on public.hommio_toki_action_once(customer_id,shopper,action_key,created_at);
alter table public.hommio_toki_action_once enable row level security;
revoke all on public.hommio_toki_action_once from public,anon,authenticated;
grant select,insert on public.hommio_toki_action_once to service_role;
revoke all on function public.hommio_toki_bind(bigint,text,text[]),public.hommio_toki_identity(bigint,text,text),
 public.hommio_card_program_context(text) from public,anon,authenticated;
grant execute on function public.hommio_toki_bind(bigint,text,text[]),public.hommio_toki_identity(bigint,text,text),
 public.hommio_card_program_context(text) to service_role;

create or replace function public.hommio_publish_program_points(p_customer bigint,p_actions jsonb,p_thresholds jsonb,p_toki boolean)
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
begin
  if jsonb_typeof(p_actions) is distinct from 'array' or jsonb_typeof(p_thresholds) is distinct from 'array' then
    raise exception 'Choose earning rules and coupon thresholds to publish.' using errcode='22023';
  end if;
  if jsonb_array_length(p_actions) not between 1 and 9
    or exists (select from jsonb_array_elements(p_actions) a group by a->>'key' having count(*)>1)
  then raise exception 'Choose different supported earning rules.' using errcode='22023'; end if;

  perform pg_advisory_xact_lock(hashtextextended('hommio-points:' || p_customer::text,0));
  if not coalesce(p_toki,false) or jsonb_array_length(p_thresholds)>0 or not exists (
    select from public.hommio_integration where customer_id=p_customer and provider='toki' and status='ready'
  ) then
    raise exception 'Points are managed by the connected loyalty provider.' using errcode='55000';
  end if;

  for rule in select a from jsonb_array_elements(p_actions) a order by a->>'key' loop
    action := rule->>'key';
    expected := rule->'expected';
    if action is null or action not in ('add_shopping_item','open_card','click_recommended_product','claim_coupon','purchase_cta_click','complete_recipe','connect_shopify','first_nfc_tap','monthly_nfc_goal')
      or jsonb_typeof(rule->'enabled') is distinct from 'boolean'
      or coalesce(jsonb_typeof(rule->'points'),'missing') not in ('number','null')
      or coalesce(jsonb_typeof(rule->'maxCompletionsPerDay'),'missing') not in ('number','null')
      or jsonb_typeof(expected) is distinct from 'object'
    then raise exception 'Check the earning rule.' using errcode='22023'; end if;
    next_enabled := (rule->>'enabled')::boolean;
    next_points := (rule->>'points')::integer;
    next_daily := (rule->>'maxCompletionsPerDay')::integer;
    if (next_enabled and next_points is null) or next_points < 0 or next_daily < 1
      or (action in ('first_nfc_tap','monthly_nfc_goal') and next_daily is not null) then
      raise exception 'Check the earning rate and daily limit.' using errcode='22023';
    end if;
    if p_toki and action not in ('add_shopping_item','open_card','click_recommended_product','purchase_cta_click','complete_recipe','connect_shopify','first_nfc_tap','monthly_nfc_goal') then raise exception 'This action has no verified Toki earning path.' using errcode='22023'; end if;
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
  return jsonb_array_length(p_actions);
end;
$$;
revoke all on function public.hommio_publish_program_points(bigint,jsonb,jsonb,boolean) from public,anon,authenticated;
grant execute on function public.hommio_publish_program_points(bigint,jsonb,jsonb,boolean) to service_role;
-- A uniqueness receipt is consumed before the one outbound request. No replay queue or balance.
create function public.hommio_toki_reserve(p_customer bigint,p_shopper text,p_key text,p_op uuid,p_subject text)
returns integer language plpgsql set search_path='' as $$
declare rule public.hommio_brand_action%rowtype; since_day timestamptz:=date_trunc('day',now(),'UTC'); n int;
begin
  select a.* into rule from public.hommio_brand_action a join public.hommio_action_def d on d.key=a.action_key and d.active
    where a.customer_id=p_customer and a.action_key=p_key and a.enabled and a.points>0
    and coalesce(a.shopping_points_published_at,a.earning_points_published_at) is not null;
  if not found then return 0; end if;
  perform pg_advisory_xact_lock(hashtextextended(concat_ws(':','toki',p_customer,p_shopper,p_key),0));
  if exists(select from public.hommio_toki_action_once where customer_id=p_customer and shopper=p_shopper and action_key=p_key
    and ((p_key='open_card' and created_at>=since_day) or (subject=p_subject and
    (p_key in ('complete_recipe','connect_shopify','first_nfc_tap','monthly_nfc_goal') or
      (p_key in ('click_recommended_product','purchase_cta_click') and created_at>=since_day))))) then return 0; end if;
  if rule.max_completions_per_day is not null and rule.max_completions_per_day <=
    (select count(*) from public.hommio_toki_action_once where customer_id=p_customer and shopper=p_shopper and action_key=p_key and created_at>=since_day)
  then return 0; end if;
  insert into public.hommio_toki_action_once(customer_id,shopper,action_key,operation_id,subject)
  values(p_customer,p_shopper,p_key,p_op,p_subject) on conflict do nothing;
  get diagnostics n=row_count;
  return case when n=1 then rule.points else 0 end;
end $$;

create table public.hommio_toki_recipe_attempt (
  customer_id bigint not null, sn text not null, shopper text not null, recipe_id uuid not null references public.hommio_recipe(id) on delete cascade,
  token uuid not null, started_at timestamptz not null, primary key(customer_id,sn,shopper,recipe_id),
  foreign key(customer_id,sn) references public.hommio_card(customer_id,sn) on delete cascade
);
alter table public.hommio_toki_recipe_attempt enable row level security;
revoke all on public.hommio_toki_recipe_attempt from public,anon,authenticated;
grant select,insert,update,delete on public.hommio_toki_recipe_attempt to service_role;

create function public.hommio_toki_card_action(p_sn text,p_hash text,p_shopper text,p_kind text,p_data jsonb)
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
          and e.properties ? 'toki_shopper' and e.properties->>'toki_shopper'=shopper and e.id<>op) then
          keys:=array_append(keys,'first_nfc_tap');
        end if;
        if (select count(*) from (select from public.hommio_event e where e.customer_id=c.customer_id and e.name='open_card'
          and e.properties ? 'toki_shopper' and e.properties->>'toki_shopper'=shopper and occurred_at>=date_trunc('month',now(),'UTC') limit 5) x)=4 then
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
      earned:=public.hommio_toki_reserve(c.customer_id,shopper,k,op,case when k='monthly_nfc_goal' then to_char(now() at time zone 'UTC','YYYY-MM') else coalesce(subject,'') end);
      if earned>0 then awards:=awards||jsonb_build_array(jsonb_build_object('key',k,'points',earned,'operation',op));end if;
    end loop;
  end if;
  return jsonb_build_object('result',value,'awards',awards);
end $$;
revoke all on function public.hommio_toki_reserve(bigint,text,text,uuid,text),public.hommio_toki_card_action(text,text,text,text,jsonb) from public,anon,authenticated;
grant execute on function public.hommio_toki_card_action(text,text,text,text,jsonb) to service_role;
grant execute on function public.hommio_toki_reserve(bigint,text,text,uuid,text) to service_role;

-- Paid survey eligibility belongs to the signed-in store member across registered cards.
alter table public.hommio_survey_response add column toki_shopper text;
create index hommio_survey_member_latest on public.hommio_survey_response(survey_id,toki_shopper,created_at desc)
  where toki_shopper is not null;
create index hommio_member_opens on public.hommio_event(customer_id,(properties->>'toki_shopper'),occurred_at)
  where name='open_card' and properties ? 'toki_shopper';
create or replace function public.hommio_card_earn_page(p_sn text)
returns jsonb language sql stable set search_path='' as $$
  select case when c.toki then jsonb_build_object('toki',true,'customer',c.customer_id,'tierTargeted',
    exists(select from public.hommio_audience_rule r where r.customer_id=c.customer_id and r.owner_type='survey' and r.dimension_key='membership_tier'))
    else jsonb_build_object('surveys',public.hommio_earn_surveys(p_sn)) end
  from public.hommio_card_program_context(p_sn) c where c.channel='dtc'
$$;
create function public.hommio_toki_earn_surveys(p_sn text,p_id uuid,p_hash text,p_tier text)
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
    and not exists (
      select from public.hommio_audience_rule r
      where (r.customer_id,r.owner_type,r.owner_id)=(c.customer_id,'survey',s.id)
        and not coalesce(
          r.kind='batch' and r.box_id=c.box_id or
          r.kind='dimension' and r.operator='eq' and r.dimension_key='membership_tier' and who.shopper is not null and lower(p_tier)=lower(r.value) or
          r.kind='dimension' and r.operator='eq' and exists (
            select from public.hommio_dimension_value d
            join public.hommio_dimension_def f on f.key=d.dimension_key
            where d.customer_id=c.customer_id and d.sn=c.sn and d.dimension_key=r.dimension_key
              and lower(d.value)=lower(r.value) and c.channel=any(f.channels)
              and f.filterable and f.requires='always'
          ),false)
    )
    and not exists (
      select from public.hommio_content_block b join public.hommio_campaign k
        on (k.id,k.customer_id,k.channel)=(b.owner_id,c.customer_id,c.channel)
      where b.customer_id=c.customer_id and b.owner_type='campaign'
        and b.block_type='survey_coupon_reward' and b.payload->>'surveyId'=s.id::text
        and k.status='published' and now() between k.starts_at and k.ends_at
    )
$$;

create function public.hommio_submit_toki_survey(
  p_sn text, p_id uuid, p_operation uuid, p_answers jsonb,p_hash text,p_shopper text,p_tier text
) returns jsonb language plpgsql set search_path = '' as $$
declare
  card record;
  survey jsonb;
  submission uuid;
  session_shopper text; paid boolean;
  points_to_grant integer;
begin
  select * into card from public.hommio_card_program_context(p_sn) where toki;
  if not found then return jsonb_build_object('state','unavailable'); end if;

  perform pg_advisory_xact_lock_shared(hashtextextended('hommio_campaign:' || card.customer_id::text,0));
  select coalesce(s.points,0)>0 into paid from public.hommio_survey s
    where (s.id,s.customer_id,s.channel)=(p_id,card.customer_id,card.channel) for key share;
  if not found then return jsonb_build_object('state','unavailable'); end if;
  session_shopper:=public.hommio_toki_identity(card.customer_id,p_sn,p_hash)->>'shopper';
  if paid and (session_shopper is null or p_shopper is distinct from session_shopper) then
    return jsonb_build_object('state','membership_required');
  end if;
  perform pg_advisory_xact_lock(hashtextextended(concat_ws(':','hommio_toki_survey',card.customer_id,p_id,
    case when paid then session_shopper else p_sn end),0));
  if exists(select from public.hommio_event e where e.customer_id=card.customer_id and e.name='complete_survey'
    and e.properties->>'operation_id'=p_operation::text and e.properties->>'survey_id'=p_id::text
    and (case when paid then e.properties->>'toki_shopper'=session_shopper else e.sn=p_sn end)) then
    return jsonb_build_object('state','completed','points',0);
  end if;

  survey:=public.hommio_toki_earn_surveys(p_sn,p_id,p_hash,p_tier)->0;
  if survey is null then return jsonb_build_object('state','unavailable'); end if;
  if p_operation is null or jsonb_typeof(p_answers) is distinct from 'array' then
    return jsonb_build_object('state','invalid');
  end if;
  if jsonb_array_length(p_answers)=0 or exists (
    select from jsonb_array_elements(p_answers) a where not exists (
      select from public.hommio_survey_question q where q.survey_id=p_id
        and q.id::text=a->>'questionId' and a->>'option'=any(q.options)
    )
  ) or exists (
    select from public.hommio_survey_question q where q.survey_id=p_id and q.required
      and not exists (select from jsonb_array_elements(p_answers) a where a->>'questionId'=q.id::text)
  ) or exists (
    select from jsonb_array_elements(p_answers) a group by a->>'questionId' having count(*)>1
  ) then return jsonb_build_object('state','invalid'); end if;

  points_to_grant := (survey->>'points')::integer;
  submission := gen_random_uuid();
  insert into public.hommio_survey_response(survey_id,question_id,sn,answer,submission_id,toki_shopper)
    select p_id,(a->>'questionId')::uuid,p_sn,a->>'option',submission,session_shopper from jsonb_array_elements(p_answers) a;
  insert into public.hommio_event(customer_id,sn,channel,name,occurred_at,properties)
    values(card.customer_id,p_sn,card.channel,'complete_survey',now(),
      jsonb_build_object('survey_id',p_id,'submission_id',submission,'operation_id',p_operation,'points_requested',points_to_grant,'toki_shopper',session_shopper));
  return jsonb_build_object('state','completed','points',0,'requested',points_to_grant);
end
$$;


revoke all on function public.hommio_toki_earn_surveys(text,uuid,text,text),public.hommio_submit_toki_survey(text,uuid,uuid,jsonb,text,text,text),public.hommio_card_earn_page(text) from public,anon,authenticated;
grant execute on function public.hommio_toki_earn_surveys(text,uuid,text,text),public.hommio_submit_toki_survey(text,uuid,uuid,jsonb,text,text,text),public.hommio_card_earn_page(text) to service_role;

-- 20261203201000_hommio_toki_member_audience.sql
-- Brand-wide tier names from successful provider responses, without member identifiers or balances.
create table public.hommio_toki_tier (
  customer_id bigint not null references public.customer(id), name text not null, primary key(customer_id,name)
);
alter table public.hommio_toki_tier enable row level security;
revoke all on public.hommio_toki_tier from public,anon,authenticated;
grant select,insert on public.hommio_toki_tier to service_role;

create function public.hommio_toki_program(p_customer bigint,p_channel text) returns boolean
language sql stable set search_path='' as $$
  select p_channel='dtc' and exists(select from public.hommio_integration where customer_id=p_customer and provider='toki' and status='ready')
$$;

create or replace function public.hommio_campaign_v11_options(p_customer bigint,p_channel text)
returns jsonb language sql stable set search_path = '' as $$
  with boxes as (
    select b.id,b.box_code,b.order_id
    from public.hommio_box b join public.hommio_order_channel o using(customer_id,order_id)
    where b.customer_id=p_customer and o.channel=p_channel
  ), observed as (
    select distinct d.dimension_key,d.value
    from public.hommio_dimension_value d join public.hommio_card c using(customer_id,sn)
    join boxes b on b.id=c.box_id
    where d.customer_id=p_customer and nullif(btrim(d.value),'') is not null
  ), dimensions as (
    select f.key,f.label,coalesce(jsonb_agg(o.value order by o.value) filter(where o.value is not null),'[]'::jsonb) as values
    from public.hommio_dimension_def f left join observed o on o.dimension_key=f.key
    where f.filterable and f.requires='always' and p_channel=any(f.channels)
      and f.key in ('shopping_ingredient','amazon_asin')
    group by f.key,f.label
    union all select 'membership_tier','Membership tier',jsonb_agg(t.name order by t.name)
    from public.hommio_toki_tier t where t.customer_id=p_customer and public.hommio_toki_program(p_customer,p_channel)
    having count(*)>0
  )
  select jsonb_build_object(
    'toki',public.hommio_toki_program(p_customer,p_channel),
    'batches',coalesce((select jsonb_agg(jsonb_build_object('id',id,'label',box_code,'orderId',order_id) order by box_code,id) from boxes),'[]'::jsonb),
    'dimensions',coalesce((select jsonb_agg(to_jsonb(dimensions) order by label,key) from dimensions),'[]'::jsonb)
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
    where f.filterable and f.requires='always' and f.grain='sn' and p_channel=any(f.channels)
    group by f.key, f.label
    union all
    select 'membership_tier','Membership tier',jsonb_agg(jsonb_build_object('value',t.name,'label',t.name) order by t.name)
    from public.hommio_toki_tier t where t.customer_id=p_customer and public.hommio_toki_program(p_customer,p_channel)
    having count(*)>0
    union all
    select 'batch','Batch',jsonb_agg(jsonb_build_object('value',id,'label',box_code) order by box_code,id) from boxes having count(*)>0
  )
  select coalesce(jsonb_agg(to_jsonb(choices) order by label,key),'[]'::jsonb) from choices
$$;
create or replace function public.hommio_change_campaign(
  p_customer bigint,p_channel text,p_action text,p_id uuid,p_revision integer,p_data jsonb
) returns jsonb language plpgsql set search_path = '' as $$
declare
  prior public.hommio_campaign%rowtype;
  changed public.hommio_campaign%rowtype;
  target_id uuid := p_id;
  operation uuid;
  starts timestamptz;
  ends timestamptz;
  published_id uuid;
  banner jsonb;
  reward jsonb;
  rules jsonb;
  blocks jsonb;
  rank_order integer;
  campaign_name text;
  checked_at timestamptz;
begin
  if p_channel is null or p_channel not in ('dtc','amazon')
    or p_action is null or p_action not in ('draft','publish','pause','resume','end')
    or jsonb_typeof(p_data) is distinct from 'object'
  then raise exception 'Invalid campaign action.' using errcode='22023'; end if;

  perform pg_advisory_xact_lock(hashtextextended('hommio_campaign:' || p_customer::text,0));
  checked_at := clock_timestamp();
  if p_id is null then
    operation := (p_data->>'creationKey')::uuid;
    if p_action not in ('draft','publish') or operation is null then
      raise exception 'Choose a campaign or supply its creation key.' using errcode='22023';
    end if;
    select * into changed from public.hommio_campaign where (customer_id,channel,creation_key)=(p_customer,p_channel,operation);
    if found then
      return jsonb_build_object('id',changed.id,'status',changed.status,'revision',changed.revision);
    end if;
  else
    select * into prior from public.hommio_campaign where (id,customer_id,channel)=(p_id,p_customer,p_channel) for update;
    if not found then raise exception 'Campaign not found in this channel.' using errcode='P0002'; end if;
    if prior.revision is distinct from p_revision then
      raise exception 'This campaign changed. Refresh and try again.' using errcode='55000';
    end if;
  end if;

  if p_action in ('draft','publish') then
    campaign_name := btrim(p_data->>'name');
    if nullif(campaign_name,'') is null or char_length(campaign_name)>100 then
      raise exception 'Enter a campaign name of up to 100 characters.' using errcode='22023';
    end if;
    if prior.status='ended' then raise exception 'Ended campaigns are read-only.' using errcode='55000'; end if;
  end if;

  if p_action='draft' then
    target_id:=public.hommio_save_campaign(p_customer,p_id,p_channel,campaign_name,
      coalesce(prior.starts_at,checked_at),coalesce(prior.ends_at,checked_at),
      coalesce(prior.priority,3),'[]'::jsonb,'[]'::jsonb,p_data-'creationKey');
  elsif p_action='publish' then
    starts:=nullif(p_data->>'startsAt','')::timestamptz;
    ends:=nullif(p_data->>'endsAt','')::timestamptz;
    rank_order:=(p_data->>'priority')::integer;
    rules:=p_data->'audience';
    banner:=p_data->'banner';
    reward:=p_data->'surveyReward';
    if starts is null or ends is null or ends<=greatest(starts,checked_at)
      or rank_order is null or rank_order not between 1 and 99
      or jsonb_typeof(rules) is distinct from 'array' or jsonb_typeof(banner) is distinct from 'object'
    then raise exception 'Check the campaign dates, priority, audience and Banner.' using errcode='22023'; end if;
    if (p_data->>'audienceMode'='all' and jsonb_array_length(rules)<>0)
      or (p_data->>'audienceMode'='conditions' and jsonb_array_length(rules)=0)
      or coalesce(p_data->>'audienceMode','') not in ('all','conditions')
      or exists (
        select from jsonb_array_elements(rules) r
        where not coalesce(
          r->>'kind'='batch' and exists (
            select from public.hommio_box b join public.hommio_order_channel o using(customer_id,order_id)
            where (b.id::text,b.customer_id,o.channel)=(r->>'boxId',p_customer,p_channel)
          )
          or r->>'kind'='dimension' and r->>'dimensionKey'='membership_tier' and public.hommio_toki_program(p_customer,p_channel)
            and exists(select from public.hommio_toki_tier t where t.customer_id=p_customer and t.name=r->>'value')
          or r->>'kind'='dimension' and nullif(btrim(r->>'value'),'') is not null and char_length(r->>'value')<=160
             and exists (
               select from public.hommio_dimension_def f where f.key=r->>'dimensionKey'
                 and f.filterable and f.requires='always' and p_channel=any(f.channels)
                 and (f.key='shopping_ingredient' or (f.key='amazon_asin' and p_channel='amazon' and r->>'value' ~* '^[a-z0-9]{10}$'))
             ),false)
      )
    then raise exception 'Choose all cards or valid audience conditions in this channel.' using errcode='22023'; end if;

    if nullif(btrim(banner->>'alt'),'') is null or not exists (
      select from public.hommio_campaign_banner_asset a
      where (a.customer_id,a.channel,a.image_url)=(p_customer,p_channel,banner->>'imageUrl')
    ) then raise exception 'Upload or generate a Banner image for this channel.' using errcode='22023'; end if;

    if banner->>'destinationType'='product' then
      if nullif(banner->>'url','') is not null or not exists (
        select from public.hommio_product p
        where (p.id::text,p.customer_id,p.channel)=(banner->>'productId',p_customer,p_channel)
          and p.status is distinct from 'draft' and p.status is distinct from 'archived'
          and p.url ~* '^https://[^/?#[:space:]@]+([/?#]|$)'
      ) then raise exception 'Choose an available product from this channel.' using errcode='22023'; end if;
    elsif banner->>'destinationType'='activity' then
      if nullif(banner->>'productId','') is not null or
        coalesce(banner->>'url','') !~* '^https://[^/?#[:space:]@]+([/?#]|$)'
      then raise exception 'Enter one HTTPS activity link.' using errcode='22023'; end if;
    else raise exception 'Choose one Banner destination.' using errcode='22023'; end if;

    blocks := jsonb_build_array(jsonb_build_object('block_type','hero','payload',banner || jsonb_build_object('title',campaign_name)));
    if reward is not null and reward<>'null'::jsonb then
      if p_channel<>'dtc' or not exists (
        select from public.hommio_survey s
        join public.hommio_coupon c on (c.customer_id,c.channel)=(s.customer_id,s.channel)
        join public.fc_coupon_campaign issuing on issuing.customer_id=c.customer_id and issuing.status='active'
          and (issuing.campaign_id=c.campaign_id or (c.campaign_id is null and issuing.shopify_discount_node_id=c.external_id))
        where (s.id::text,s.customer_id,s.channel)=(reward->>'surveyId',p_customer,p_channel)
          and c.id::text=reward->>'couponId' and c.source='shopify' and c.enabled and c.claim_limit is distinct from 0
          and coalesce(to_jsonb(s)->>'lifecycle_state','scheduled')='scheduled'
          and s.starts_at is not null and s.ends_at>checked_at
      ) then raise exception 'Choose a published survey and an issuable DTC coupon.' using errcode='22023'; end if;
      blocks := blocks || jsonb_build_array(jsonb_build_object('block_type','survey_coupon_reward','payload',reward));
    end if;
    published_id:=public.hommio_save_campaign(p_customer,p_id,p_channel,campaign_name,starts,ends,rank_order,rules,blocks,null);
    target_id:=published_id;
    update public.hommio_campaign set description=nullif(btrim(p_data->>'description'),'') where id=target_id;
  else
    if prior.status not in ('published','paused') or prior.ends_at<=checked_at
      or (p_action='pause' and prior.status<>'published')
      or (p_action='resume' and prior.status<>'paused')
    then raise exception 'The campaign cannot change from its current status.' using errcode='55000'; end if;
    if p_action='resume' and exists (
      select from public.hommio_content_block ours
      join public.hommio_content_block theirs on theirs.customer_id=ours.customer_id and theirs.owner_type='campaign'
        and theirs.block_type='survey_coupon_reward' and theirs.payload->>'surveyId'=ours.payload->>'surveyId'
      join public.hommio_campaign other on (other.id,other.customer_id,other.channel)=(theirs.owner_id,p_customer,p_channel)
      where (ours.customer_id,ours.owner_type,ours.owner_id,ours.block_type)=(p_customer,'campaign',p_id,'survey_coupon_reward')
        and other.status='published' and other.id<>p_id and other.starts_at<=prior.ends_at and other.ends_at>=prior.starts_at
    ) then raise exception 'The survey reward is already in a campaign during this window.' using errcode='55000'; end if;
    update public.hommio_campaign set status=case p_action when 'pause' then 'paused' when 'end' then 'ended' else 'published' end
      where id=target_id;
  end if;
  if operation is not null then
    update public.hommio_campaign set creation_key=operation where id=target_id;
  end if;
  select * into changed from public.hommio_campaign where id=target_id;
  return jsonb_build_object('id',changed.id,'status',changed.status,'revision',changed.revision);
end
$$;
create or replace function public.hommio_change_survey(
  p_customer bigint, p_channel text, p_action text, p_id uuid, p_revision integer, p_data jsonb
) returns jsonb language plpgsql set search_path = '' as $$
declare
  existing public.hommio_survey%rowtype;
  chosen public.hommio_survey%rowtype;
  new_id uuid := p_id;
  operation uuid;
  desired text;
  phase text;
  edited jsonb;
  rules jsonb;
  questions jsonb;
  title text;
  start_at timestamptz;
  end_at timestamptz;
  checked_at timestamptz;
begin
  if p_channel not in ('dtc','amazon') or p_channel is null
    or p_action not in ('save','copy','publish','withdraw','pause','resume') or p_action is null
    or jsonb_typeof(p_data) is distinct from 'object'
  then raise exception 'Invalid survey action' using errcode='22023'; end if;

  -- Use the lock already shared by wallet submissions and Campaign survey submissions.
  perform pg_advisory_xact_lock(hashtextextended('hommio_campaign:' || p_customer::text,0));
  checked_at := clock_timestamp();
  if p_action='copy' or (p_action='save' and p_id is null) then
    operation := (p_data->>'creationKey')::uuid;
    if operation is null then raise exception 'Missing survey creation key' using errcode='22023'; end if;
    select * into chosen from public.hommio_survey
      where (customer_id,channel,creation_key)=(p_customer,p_channel,operation);
    if found then return jsonb_build_object('id',chosen.id,'revision',chosen.revision); end if;
  end if;

  if p_id is not null then
    select * into existing from public.hommio_survey
      where (id,customer_id,channel)=(p_id,p_customer,p_channel) for update;
    if not found then raise exception 'Survey was not found in this channel' using errcode='P0002'; end if;
    if p_revision is distinct from existing.revision then
      raise exception 'This survey changed. Refresh it before trying again.' using errcode='55000';
    end if;
    phase := case
      when existing.lifecycle_state='draft' then 'draft'
      when existing.ends_at<=checked_at then 'ended'
      when existing.lifecycle_state='paused' then 'paused'
      when existing.starts_at is null or existing.ends_at is null then 'unscheduled'
      when existing.starts_at>checked_at then 'upcoming'
      else 'active'
    end;
  elsif p_action<>'save' then
    raise exception 'Missing survey' using errcode='22023';
  end if;

  if p_action='copy' then
    select coalesce(jsonb_agg(jsonb_build_object('kind',kind,'boxId',box_id,'dimensionKey',dimension_key,'value',value)),'[]'::jsonb)
      into rules from public.hommio_audience_rule
      where (customer_id,owner_type,owner_id)=(p_customer,'survey',p_id);
    select coalesce(jsonb_agg(jsonb_build_object('prompt',prompt,'required',required,'options',options) order by position,id),'[]'::jsonb)
      into questions from public.hommio_survey_question where survey_id=p_id;
    edited := public.hommio_save_survey(p_customer,null,p_channel,existing.title || ' (copy)',existing.starts_at,existing.ends_at,
      existing.points,existing.max_points,existing.repeat_days,rules,questions);
    new_id := (edited->>'id')::uuid;
    update public.hommio_survey set lifecycle_state='draft',purpose=existing.purpose,internal_notes=existing.internal_notes,
      creation_key=operation,updated_at=checked_at where id=new_id returning * into chosen;
  elsif p_action='save' then
    if p_id is not null and phase not in ('draft','unscheduled','paused') then
      raise exception 'This survey is read-only. Duplicate the survey to make changes.' using errcode='55000';
    end if;
    desired := case when phase='paused' then 'paused' else p_data->>'state' end;
    if desired is null or (desired not in ('draft','scheduled') and phase is distinct from 'paused') then
      raise exception 'Invalid survey state' using errcode='22023';
    end if;
    title := btrim(p_data->>'title');
    start_at := nullif(p_data->>'startsAt','')::timestamptz;
    end_at := nullif(p_data->>'endsAt','')::timestamptz;
    rules := p_data->'audience';
    questions := p_data->'questions';
    if nullif(title,'') is null or char_length(title)>300
      or (start_at is not null and end_at is not null and end_at<=start_at)
      or jsonb_typeof(rules) is distinct from 'array' or jsonb_typeof(questions) is distinct from 'array'
    then raise exception 'Check the survey name, schedule, questions and audience' using errcode='22023'; end if;

    if jsonb_array_length(questions)=0 or exists (
      select from jsonb_array_elements(questions) q
      where nullif(btrim(q->>'prompt'),'') is null or jsonb_typeof(q->'required') is distinct from 'boolean'
        or case when jsonb_typeof(q->'options')='array' then
          jsonb_array_length(q->'options')<2 or exists (
            select from jsonb_array_elements_text(q->'options') as a(value)
            group by btrim(a.value) having count(*)>1 or nullif(btrim(a.value),'') is null
          )
        else true end
    ) then raise exception 'Each question needs text and at least two unique options' using errcode='22023'; end if;

    edited := public.hommio_save_survey(p_customer,p_id,p_channel,title,start_at,end_at,
      (p_data->>'points')::integer,(p_data->>'maxPoints')::integer,coalesce((p_data->>'repeatDays')::integer,0),rules,questions);
    new_id := (edited->>'id')::uuid;
    update public.hommio_survey set lifecycle_state=desired,purpose=nullif(btrim(p_data->>'purpose'),''),
      internal_notes=nullif(btrim(p_data->>'notes'),''),creation_key=coalesce(creation_key,operation)
    where id=new_id returning * into chosen;
  else
    desired := case
      when p_action='publish' and phase in ('draft','unscheduled') then 'scheduled'
      when p_action='withdraw' and phase='upcoming' then 'draft'
      when p_action='pause' and phase='active' then 'paused'
      when p_action='resume' and phase='paused' and checked_at>=existing.starts_at then 'scheduled'
    end;
    if desired is null then
      raise exception 'This survey cannot change status from its current state.' using errcode='55000';
    end if;
    update public.hommio_survey set lifecycle_state=desired where id=new_id returning * into chosen;
  end if;

  if p_action='save' or desired='scheduled' then
    if exists (
      select from public.hommio_audience_rule r
      where (r.customer_id,r.owner_type,r.owner_id)=(p_customer,'survey',new_id)
        and not (
          r.kind='batch' and exists (
            select from public.hommio_box b join public.hommio_order_channel o using (customer_id,order_id)
            where (b.id,b.customer_id,o.channel)=(r.box_id,p_customer,p_channel)
          )
          or r.kind='dimension' and r.dimension_key='membership_tier' and public.hommio_toki_program(p_customer,p_channel)
            and exists(select from public.hommio_toki_tier t where t.customer_id=p_customer and t.name=r.value)
          or r.kind='dimension' and nullif(btrim(r.value),'') is not null and exists (
            select from public.hommio_dimension_def d where d.key=r.dimension_key and d.filterable
              and d.grain='sn' and d.requires='always' and p_channel=any(d.channels)
          )
        )
    ) then raise exception 'Choose audience conditions available to this brand and channel.' using errcode='22023'; end if;
  end if;
  if desired='scheduled' then
    if chosen.starts_at is null or chosen.ends_at is null or chosen.ends_at<=greatest(chosen.starts_at,checked_at) then
      raise exception 'Choose a valid start time and a future end time.' using errcode='22023';
    end if;
    if not exists (select from public.hommio_audience_rule where (customer_id,owner_type,owner_id)=(p_customer,'survey',new_id)) then
      raise exception 'Choose at least one audience condition.' using errcode='22023';
    end if;
    if not exists (select from public.hommio_survey_question where survey_id=new_id)
      or exists (select from public.hommio_survey_question q where survey_id=new_id
        and (nullif(btrim(q.prompt),'') is null or cardinality(q.options)<2 or exists (
          select from unnest(q.options) as a(value)
          group by btrim(a.value) having count(*)>1 or nullif(btrim(a.value),'') is null
        )))
    then raise exception 'Check the questions and answer options before publishing.' using errcode='22023'; end if;
  end if;
  return jsonb_build_object('id',chosen.id,'revision',chosen.revision);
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
    from public.hommio_campaign k where (k.customer_id,k.channel)=(p_customer,p_channel)
  ), cards as (
    select c.sn,c.box_id
    from public.hommio_card c join public.hommio_box b on (c.customer_id,c.box_id)=(b.customer_id,b.id)
    join public.hommio_order_channel o on (b.customer_id,b.order_id)=(o.customer_id,o.order_id)
    where c.customer_id=p_customer and o.channel=p_channel
  )
  select coalesce(jsonb_object_agg(k.id,(select count(*) from cards c
    where public.hommio_campaign_v11_matches(p_customer,p_channel,c.sn,c.box_id,k.rules))),'{}'::jsonb)
  from campaign_rules k
  where not exists(select from jsonb_array_elements(k.rules) r where r->>'dimensionKey'='membership_tier') and jsonb_typeof(k.rules)='array' and (k.status<>'draft' or k.mode='all' or jsonb_array_length(k.rules)>0)
$$;
create or replace function public.hommio_member_home(p_sn text,p_tier text) returns jsonb language sql stable set search_path='' as $$
with ctx as (select * from public.hommio_card_context(p_sn)),
eligible as (
 select k.* from ctx c join public.hommio_campaign k using(customer_id,channel)
 where k.status='published' and now() between k.starts_at and k.ends_at
 and (not exists(select from public.hommio_audience_rule r where r.customer_id=c.customer_id and r.owner_type='campaign' and r.owner_id=k.id and r.kind='batch')
 or exists(select from public.hommio_audience_rule r where r.customer_id=c.customer_id and r.owner_type='campaign' and r.owner_id=k.id and r.kind='batch' and r.box_id=c.box_id))
 and not exists(select from public.hommio_audience_rule r where r.customer_id=c.customer_id and r.owner_type='campaign' and r.owner_id=k.id and r.kind='dimension'
 and not coalesce(r.dimension_key='membership_tier' and r.operator='eq' and lower(r.value)=lower(p_tier),false)
 and not exists(
 select from public.hommio_dimension_value d join public.hommio_dimension_def f on f.key=d.dimension_key
 where d.customer_id=c.customer_id and d.sn=c.sn and d.dimension_key=r.dimension_key and lower(d.value)=lower(r.value)
 and f.filterable and f.requires='always' and c.channel=any(f.channels) and r.operator='eq' and f.key in ('shopping_ingredient','amazon_asin')))),
campaign_banners as (
 select case when b.payload->>'destinationType'='product'
             then jsonb_set(b.payload,'{url}',to_jsonb(p.url),true)
             else b.payload end as payload,
        b.id,b.sort,k.priority,k.id as owner
 from eligible k
 join public.hommio_content_block b on b.customer_id=k.customer_id and b.owner_type='campaign'
   and b.owner_id=k.id and b.block_type='hero'
 left join public.hommio_product p on b.payload->>'destinationType'='product'
   and (p.id,p.customer_id,p.channel)=(case when b.payload->>'productId' ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
        then (b.payload->>'productId')::uuid end,k.customer_id,k.channel)
   and p.status is distinct from 'draft' and p.status is distinct from 'archived'
   and p.url ~* '^https://[^/?#[:space:]@]+([/?#]|$)'
 where b.payload->>'destinationType' is distinct from 'product' or p.id is not null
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
create or replace function public.hommio_toki_storefront_home(p_sn text,p_hash text,p_tier text)
returns jsonb language sql stable set search_path='' as $$
  with home as materialized (select public.hommio_member_home(p_sn,case when public.hommio_toki_identity(c.customer_id,p_sn,p_hash) is not null then p_tier end) as model
    from public.hommio_card_program_context(p_sn) c where c.toki)
  select home.model || jsonb_build_object('storefront', (
    select jsonb_build_object('domain', cfg.storefront_shop_domain, 'origin', cfg.storefront_origin)
    from public.hommio_card c
    join public.hommio_channel_content cfg on cfg.customer_id=c.customer_id and cfg.channel='dtc'
    where c.sn=p_sn and home.model->>'channel'='dtc' and cfg.storefront_shop_domain is not null
  )) from home
$$;
-- All publishers pass through this constraint, including older administration endpoints.
create function public.hommio_check_coupon_program() returns trigger language plpgsql set search_path='' as $$
begin
  if new.owner_type='campaign' and new.block_type='survey_coupon_reward' and public.hommio_toki_program(new.customer_id,'dtc') then
    raise exception 'Toki coupon redemption options are unavailable for this campaign.' using errcode='55000';
  end if;
  return new;
end $$;
create trigger hommio_check_coupon_program before insert or update on public.hommio_content_block for each row
  when (new.owner_type='campaign' and new.block_type='survey_coupon_reward') execute function public.hommio_check_coupon_program();
revoke all on function public.hommio_check_coupon_program(),public.hommio_toki_program(bigint,text),
  public.hommio_member_home(text,text),public.hommio_toki_storefront_home(text,text,text) from public,anon,authenticated;
grant execute on function public.hommio_toki_program(bigint,text),public.hommio_member_home(text,text),public.hommio_toki_storefront_home(text,text,text) to service_role;

-- 20261203202000_hommio_points_provider.sql
-- Persist the selection even if an operator later disables the last earning rule.
create table public.hommio_points_provider (
  customer_id bigint primary key references public.customer(id),
  provider text not null check (provider in ('hommio','toki'))
);
alter table public.hommio_points_provider enable row level security;
revoke all on public.hommio_points_provider from public,anon,authenticated,service_role;
grant select,insert on public.hommio_points_provider to service_role;
insert into public.hommio_points_provider select customer_id,'toki' from public.hommio_integration where provider='toki' and status='ready';
insert into public.hommio_points_provider
  select customer_id,'hommio' from (
    select customer_id from public.hommio_point_ledger where sn not like 'sample-%'
    union select customer_id from public.hommio_brand_action where coalesce(earning_points_published_at,shopping_points_published_at) is not null
    union select c.customer_id from public.hommio_coupon c join public.hommio_coupon_unlock u on u.coupon_id=c.id
      where c.source='shopify' and c.channel='dtc' and c.external_id<>'shopify-welcome' and u.points>0 and c.enabled
    union select customer_id from public.hommio_survey where channel='dtc' and points>0 and lifecycle_state='scheduled'
  ) used on conflict do nothing;
create function public.hommio_select_points_provider(p_customer bigint,p_provider text) returns void
language plpgsql set search_path='' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('hommio-points:'||p_customer,0));
  insert into public.hommio_points_provider values(p_customer,p_provider) on conflict do nothing;
  if not exists(select from public.hommio_points_provider where customer_id=p_customer and provider=p_provider) then
    raise exception 'This brand has already activated another points provider.' using errcode='55000';
  end if;
end $$;
create function public.hommio_keep_points_provider() returns trigger language plpgsql set search_path='' as $$
declare brand bigint; selected text;
begin
  if tg_table_name='hommio_integration' then
    if tg_op in ('UPDATE','DELETE') then
      if old.provider='toki' and old.status='ready' then
        if tg_op='DELETE' or (new.provider,new.status,new.customer_id) is distinct from (old.provider,old.status,old.customer_id) then
          raise exception 'Toki points are already active. Replace the key for the same program.' using errcode='55000';
        end if;
      end if;
    end if;
    if tg_op='DELETE' then return old; end if;
    if new.provider<>'toki' or new.status<>'ready' then return new; end if;
    brand:=new.customer_id;
    selected:='toki';
  elsif tg_table_name='hommio_point_ledger' then
    if new.sn like 'sample-%' then return new; end if;
    brand:=new.customer_id;
    selected:='hommio';
  elsif tg_table_name='hommio_coupon_unlock' then
    select customer_id into brand from public.hommio_coupon where id=new.coupon_id and source='shopify'
      and channel='dtc' and enabled and external_id<>'shopify-welcome' and new.points>0;
    if brand is null then return new; end if;
    selected:='hommio';
  else
    if tg_table_name='hommio_brand_action' then
      if not new.enabled or coalesce(new.earning_points_published_at,new.shopping_points_published_at) is null then return new; end if;
    elsif tg_table_name='hommio_survey' then
      if new.channel<>'dtc' or coalesce(new.points,0)<=0 or new.lifecycle_state is distinct from 'scheduled' then return new; end if;
    end if;
    brand:=new.customer_id;
    perform pg_advisory_xact_lock(hashtextextended('hommio-points:'||brand,0));
    selected:=case when public.hommio_toki_program(brand,'dtc') then 'toki' else 'hommio' end;
  end if;
  perform public.hommio_select_points_provider(brand,selected);
  return new;
end $$;
create trigger hommio_program_integration before insert or update or delete on public.hommio_integration for each row execute function public.hommio_keep_points_provider();
create trigger hommio_program_ledger before insert on public.hommio_point_ledger for each row execute function public.hommio_keep_points_provider();
create trigger hommio_program_rule before insert or update on public.hommio_brand_action for each row execute function public.hommio_keep_points_provider();
create trigger hommio_program_survey before insert or update on public.hommio_survey for each row execute function public.hommio_keep_points_provider();
create trigger hommio_program_unlock before insert or update on public.hommio_coupon_unlock for each row execute function public.hommio_keep_points_provider();
revoke all on function public.hommio_keep_points_provider(),public.hommio_select_points_provider(bigint,text) from public,anon,authenticated;
grant execute on function public.hommio_select_points_provider(bigint,text) to service_role;

-- 20261203210000_hommio_toki_catalog.sql
create table public.hommio_toki_catalog (
  customer_id bigint not null references public.customer(id),
  shop_domain text not null,
  entries jsonb not null check (jsonb_typeof(entries) = 'array'),
  started_at timestamptz not null,
  synced_at timestamptz not null,
  primary key (customer_id, shop_domain)
);
alter table public.hommio_toki_catalog enable row level security;
revoke all on public.hommio_toki_catalog from public, anon, authenticated, service_role;
grant select, insert, update on public.hommio_toki_catalog to service_role;

create function public.hommio_replace_toki_catalog(
  p_customer bigint, p_shop text, p_secret_ref text, p_connection_checked_at timestamptz,
  p_started timestamptz, p_entries jsonb
) returns void language plpgsql set search_path = '' as $$
begin
  perform 1 from public.hommio_integration i
    join public.customer_shopify_config s on s.customer_id = i.customer_id and s.shop_domain = i.toki_shop_domain
    where i.customer_id = p_customer and i.provider = 'toki' and i.status = 'ready' and s.status = 'active'
      and i.toki_shop_domain = p_shop and i.secret_ref = p_secret_ref and i.checked_at = p_connection_checked_at
    for share of i, s;
  if not found then
    raise exception 'This shop connection changed. Refresh and try again.' using errcode = '55000';
  end if;

  insert into public.hommio_toki_catalog as catalog (customer_id,shop_domain,entries,started_at,synced_at)
    values (p_customer,p_shop,p_entries,p_started,clock_timestamp())
    on conflict (customer_id,shop_domain) do update
      set entries = excluded.entries, started_at = excluded.started_at, synced_at = excluded.synced_at
      where catalog.started_at <= excluded.started_at;
end
$$;
revoke all on function public.hommio_replace_toki_catalog(bigint,text,text,timestamptz,timestamptz,jsonb) from public, anon, authenticated;
grant execute on function public.hommio_replace_toki_catalog(bigint,text,text,timestamptz,timestamptz,jsonb) to service_role;

-- 20261203211000_hommio_toki_activation.sql
alter table public.hommio_integration add column toki_provider_shop_id text;
alter table public.hommio_toki_catalog
  add column storefront_url text check (storefront_url ~ '^https://[a-zA-Z0-9][a-zA-Z0-9.-]*[.][a-zA-Z0-9]+$'),
  add column wallet_published boolean not null default false;

create function public.hommio_refresh_toki_catalog(
  p_customer bigint, p_shop text, p_toki_shop_id text, p_checked_at timestamptz,
  p_started timestamptz, p_entries jsonb, p_storefront_url text, p_wallet_published boolean
) returns void language plpgsql set search_path = '' as $$
begin
  perform 1 from public.hommio_integration i
    join public.customer_shopify_config s on s.customer_id=i.customer_id and lower(s.shop_domain)=i.toki_shop_domain
    where i.customer_id=p_customer and i.provider='toki' and i.status='ready' and s.status='active'
      and i.toki_shop_domain=p_shop and i.toki_provider_shop_id=p_toki_shop_id and i.checked_at=p_checked_at
    for share of i,s;
  if not found then
    raise exception 'The verified Toki shop or key changed. Refresh the connection and try again.' using errcode='55000';
  end if;
  insert into public.hommio_toki_catalog as saved(customer_id,shop_domain,entries,started_at,synced_at,storefront_url,wallet_published)
    values(p_customer,p_shop,p_entries,p_started,clock_timestamp(),p_storefront_url,p_wallet_published)
    on conflict(customer_id,shop_domain) do update set entries=excluded.entries,started_at=excluded.started_at,
      synced_at=excluded.synced_at,storefront_url=excluded.storefront_url,wallet_published=excluded.wallet_published
    where saved.started_at<=excluded.started_at;
end $$;

create function public.hommio_activate_toki_catalog(
  p_customer bigint, p_key text, p_shop text, p_toki_shop_id text, p_started timestamptz,
  p_entries jsonb, p_storefront_url text, p_wallet_published boolean
) returns void language plpgsql set search_path = '' as $$
declare
  old_connection public.hommio_integration%rowtype;
  verified_at timestamptz;
  secret_name text := 'HOMMIO_TOKI_KEY_' || p_customer;
begin
  if nullif(btrim(p_key),'') is null or nullif(btrim(p_toki_shop_id),'') is null or p_started is null then
    raise exception 'A verified Toki shop and credential are required.' using errcode='22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('hommio-points:' || p_customer,0));
  perform 1 from public.customer_shopify_config where customer_id=p_customer
    and lower(shop_domain)=p_shop and status='active' for share;
  if not found then
    raise exception 'The active Shopify shop changed. Refresh the connection and try again.' using errcode='55000';
  end if;

  select * into old_connection from public.hommio_integration
    where customer_id=p_customer and provider='toki' for update;
  if (old_connection.toki_shop_domain is not null and old_connection.toki_shop_domain<>p_shop)
    or (old_connection.toki_provider_shop_id is not null and old_connection.toki_provider_shop_id<>p_toki_shop_id) then
    raise exception 'Enter a key for the original Toki shop.' using errcode='55000';
  end if;
  if old_connection.checked_at>p_started then
    raise exception 'The Toki connection was updated while this key was being verified.' using errcode='55000';
  end if;

  perform public.hommio_select_points_provider(p_customer,'toki');
  perform public.fc_vault_store_secret(secret_name,p_key);
  verified_at:=clock_timestamp();
  insert into public.hommio_integration(customer_id,provider,status,secret_ref,checked_at,toki_shop_domain,toki_provider_shop_id)
    values(p_customer,'toki','ready',secret_name,verified_at,p_shop,p_toki_shop_id)
    on conflict(customer_id,provider) do update set status='ready',secret_ref=excluded.secret_ref,
      checked_at=excluded.checked_at,toki_shop_domain=excluded.toki_shop_domain,toki_provider_shop_id=excluded.toki_provider_shop_id;
  perform public.hommio_refresh_toki_catalog(p_customer,p_shop,p_toki_shop_id,verified_at,p_started,p_entries,p_storefront_url,p_wallet_published);
end $$;

create or replace function public.hommio_toki_identity(p_customer bigint,p_sn text,p_hash text) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('shopper',s.shopify_customer_id,'secretRef',i.secret_ref,
    'storefrontUrl',catalog.storefront_url,'walletPublished',catalog.wallet_published)
  from public.hommio_device_session s join public.hommio_integration i on i.customer_id=s.customer_id
  join public.customer_shopify_config store on store.customer_id=s.customer_id and store.status='active'
  left join public.hommio_toki_catalog catalog
    on (catalog.customer_id,catalog.shop_domain)=(i.customer_id,i.toki_shop_domain)
  where s.customer_id=p_customer and s.sn=p_sn and s.token_hash=p_hash and s.expires_at>now()
    and lower(s.shop_domain)=lower(store.shop_domain) and lower(s.shop_domain)=i.toki_shop_domain
    and i.provider='toki' and i.status='ready'
$$;

revoke all on function public.hommio_refresh_toki_catalog(bigint,text,text,timestamptz,timestamptz,jsonb,text,boolean),
  public.hommio_activate_toki_catalog(bigint,text,text,text,timestamptz,jsonb,text,boolean) from public,anon,authenticated;
grant execute on function public.hommio_refresh_toki_catalog(bigint,text,text,timestamptz,timestamptz,jsonb,text,boolean),
  public.hommio_activate_toki_catalog(bigint,text,text,text,timestamptz,jsonb,text,boolean) to service_role;
