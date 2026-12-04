set local lock_timeout = '5s';

-- PostgreSQL runs same-kind triggers in name order. Settle the first-tap
-- event before evaluating ordinary points for its originating opening.
alter trigger hommio_tap_earning_events on public.hommio_event rename to hommio_00_tap_earning_events;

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
    or exists(select from public.hommio_integration i
      where i.customer_id=new.customer_id and i.provider='toki' and i.status='ready')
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
revoke all on function public.hommio_toki_card_action(text,text,text,text,jsonb) from public,anon,authenticated;
grant execute on function public.hommio_toki_card_action(text,text,text,text,jsonb) to service_role;
