-- Claim the historical card ledger once, retaining its original SN and events.
create table public.hommio_point_card_claim (
  customer_id bigint not null,
  sn text not null,
  shop_domain text not null,
  shopper text not null,
  claimed_at timestamptz not null default clock_timestamp(),
  primary key(customer_id,sn),
  foreign key(customer_id,sn) references public.hommio_card(customer_id,sn)
);
create index hommio_point_claim_member on public.hommio_point_card_claim(customer_id,shop_domain,shopper,sn);
create table public.hommio_toki_point_transfer (
  id uuid primary key,
  customer_id bigint not null,
  shop_domain text not null,
  shopper text not null,
  amount bigint not null check(amount>0),
  created_at timestamptz not null default clock_timestamp(),
  foreign key(id) references public.hommio_toki_activity_event(id)
);
create index hommio_toki_transfer_member on public.hommio_toki_point_transfer(customer_id,shop_domain,shopper);
create table public.hommio_toki_point_transfer_entry (
  ledger_id uuid primary key references public.hommio_point_ledger(id),
  transfer_id uuid not null references public.hommio_toki_point_transfer(id)
);
create index hommio_toki_transfer_entry_batch on public.hommio_toki_point_transfer_entry(transfer_id);
alter table public.hommio_point_card_claim enable row level security;
alter table public.hommio_toki_point_transfer enable row level security;
alter table public.hommio_toki_point_transfer_entry enable row level security;
revoke all on public.hommio_point_card_claim,public.hommio_toki_point_transfer,public.hommio_toki_point_transfer_entry from public,anon,authenticated;
grant select,insert on public.hommio_point_card_claim,public.hommio_toki_point_transfer,public.hommio_toki_point_transfer_entry to service_role;

-- Authentication is taken only from server-supplied, verified session hashes.
create function public.hommio_point_session(p_customer bigint,p_sn text,p_hash text)
returns table(shop_domain text,shopper text) language sql stable set search_path='' as $$
  select lower(s.shop_domain),s.shopify_customer_id from public.hommio_device_session s
  join public.customer_shopify_config store on store.customer_id=s.customer_id and store.status='active'
    and lower(store.shop_domain)=lower(s.shop_domain)
  where s.customer_id=p_customer and s.sn=p_sn and s.token_hash=p_hash and s.expires_at>now()
    and nullif(s.shopify_customer_id,'') is not null
$$;
create function public.hommio_point_request_hash() returns text language sql stable set search_path='' as $$
  select coalesce(nullif(current_setting('hommio.points_verified_hash',true),''),
    (nullif(current_setting('request.headers',true),'')::jsonb)->>'x-hommio-points-session')
$$;
create function public.hommio_point_scope(p_customer bigint,p_sn text)
returns setof text language sql stable set search_path='' as $$
  with owner as (select c.* from public.hommio_point_card_claim c where c.customer_id=p_customer and c.sn=p_sn),
  verified as (select s.* from public.hommio_point_session(p_customer,p_sn,public.hommio_point_request_hash()) s)
  select p_sn where not exists(select 1 from owner)
  union all
  select c.sn from owner o join public.hommio_point_card_claim c
    on (c.customer_id,c.shop_domain,c.shopper)=(o.customer_id,o.shop_domain,o.shopper)
  where exists(select 1 from verified s where (s.shop_domain,s.shopper)=(o.shop_domain,o.shopper))
    or (nullif(current_setting('hommio.points_order_shop',true),'')=o.shop_domain
      and nullif(current_setting('hommio.points_order_shopper',true),'')=o.shopper)
$$;
create function public.hommio_point_balance(p_customer bigint,p_sn text)
returns bigint language sql stable set search_path='' as $$
  select coalesce(sum(l.points),0) from public.hommio_point_ledger l
  where l.customer_id=p_customer and l.sn in (select public.hommio_point_scope(p_customer,p_sn))
    and not exists(select 1 from public.hommio_toki_point_transfer_entry x where x.ledger_id=l.id)
$$;

-- A one-use activity per transfer batch reuses the normal receipt protocol.
-- One transfer per unexported ledger set. Never resend an uncertain write.
create function public.hommio_queue_legacy_points(p_customer bigint,p_shop text,p_shopper text)
returns void language plpgsql set search_path='' as $$
declare entries uuid[]; total bigint; rule_id uuid; batch uuid; snapshot jsonb;
begin
  perform pg_advisory_xact_lock(hashtextextended(concat_ws(':','hommio-point-member',p_customer,p_shop,p_shopper),0));
  if not exists(select 1 from public.hommio_points_provider p join public.hommio_integration i on i.customer_id=p.customer_id
    and i.provider='toki' and i.status='ready' and i.toki_shop_domain=p_shop and not coalesce(i.toki_reauthorization_required,false)
    where p.customer_id=p_customer and p.provider='toki') then return; end if;
  select array_agg(l.id),coalesce(sum(l.points),0) into entries,total
  from public.hommio_point_ledger l join public.hommio_point_card_claim c
    on (c.customer_id,c.sn)=(l.customer_id,l.sn)
  where (c.customer_id,c.shop_domain,c.shopper)=(p_customer,p_shop,p_shopper)
    and not exists(select 1 from public.hommio_toki_point_transfer_entry x where x.ledger_id=l.id);
  if total<=0 then return; end if;
  if total>9007199254740991 then raise exception 'Legacy points exceed supported transfer amount'; end if;
  batch:=gen_random_uuid();
  snapshot:=jsonb_build_object('title','Hommio historical points transfer','ruleKey','legacy_points:'||batch,
    'enabled',true,'points',total,'daily',null,'maxPoints',total);
  insert into public.hommio_toki_activity_rule(customer_id,shop_domain,rule_key,desired)
    values(p_customer,p_shop,'legacy_points:'||batch,snapshot) returning id into rule_id;
  insert into public.hommio_toki_activity_event(id,rule_id,rule_version,rule_snapshot,operation_id,shopper,subject,occurred_at)
    select batch,r.id,r.version,r.desired,batch,p_shopper,batch::text,clock_timestamp()
    from public.hommio_toki_activity_rule r where r.id=rule_id;
  insert into public.hommio_toki_point_transfer(id,customer_id,shop_domain,shopper,amount)
    values(batch,p_customer,p_shop,p_shopper,total);
  insert into public.hommio_toki_point_transfer_entry(ledger_id,transfer_id)
    select unnest(entries),batch;
end $$;

create function public.hommio_claim_member_points(p_customer bigint,p_sn text,p_hash text)
returns jsonb language plpgsql set search_path='' as $$
declare member record; owner public.hommio_point_card_claim%rowtype; inserted integer;
begin
  select * into member from public.hommio_point_session(p_customer,p_sn,p_hash);
  if not found or not exists(select from public.hommio_card_context(p_sn) c where c.customer_id=p_customer and c.channel='dtc') then
    return jsonb_build_object('state','guest');
  end if;
  perform set_config('hommio.points_verified_hash',p_hash,true);
  perform pg_advisory_xact_lock(hashtextextended(concat_ws(':','hommio-point-card',p_customer,p_sn),0));
  perform pg_advisory_xact_lock(hashtextextended(concat_ws(':','hommio-point-member',p_customer,member.shop_domain,member.shopper),0));
  perform public.hommio_retry_reauthorized_toki_events(p_customer,member.shop_domain,member.shopper);
  -- A Toki card can be used by different members. Only its native historical
  -- balance needs an immutable claim, never its ordinary Toki membership.
  if exists(select from public.hommio_points_provider p where p.customer_id=p_customer and p.provider='toki')
    and not exists(select from public.hommio_point_ledger l where l.customer_id=p_customer and l.sn=p_sn)
    and not exists(select from public.hommio_point_card_claim c where c.customer_id=p_customer and c.sn=p_sn) then
    return jsonb_build_object('state','member');
  end if;
  insert into public.hommio_point_card_claim(customer_id,sn,shop_domain,shopper)
    values(p_customer,p_sn,member.shop_domain,member.shopper) on conflict(customer_id,sn) do nothing;
  get diagnostics inserted=row_count;
  select * into strict owner from public.hommio_point_card_claim c where (c.customer_id,c.sn)=(p_customer,p_sn);
  if (owner.shop_domain,owner.shopper) is distinct from (member.shop_domain,member.shopper) then
    return jsonb_build_object('state','owned_other');
  end if;
  if inserted=1 and not public.hommio_toki_program(p_customer,'dtc') then
    insert into public.hommio_event(customer_id,sn,channel,name,occurred_at,properties)
      values(p_customer,p_sn,'dtc','connect_shopify',clock_timestamp(),jsonb_build_object('source','verified_points_claim'));
  end if;
  perform public.hommio_queue_legacy_points(p_customer,member.shop_domain,member.shopper);
  return jsonb_build_object('state','member');
end $$;

-- The old after-login trigger awarded the connection bonus by SN before a
-- claim existed. Claim inside that same session transaction before scoring.
create or replace function public.hommio_record_shopify_connection() returns trigger
language plpgsql set search_path='' as $$
begin
  perform public.hommio_claim_member_points(new.customer_id,new.sn,new.token_hash);
  if public.hommio_toki_program(new.customer_id,'dtc') and exists(select from public.hommio_brand_action a
      where a.customer_id=new.customer_id and a.action_key='connect_shopify' and a.enabled and a.earning_points_published_at is not null) then
    insert into public.hommio_event(customer_id,sn,channel,name,occurred_at,properties)
      select c.customer_id,c.sn,c.channel,'connect_shopify',clock_timestamp(),'{}'::jsonb
      from public.hommio_card_context(new.sn) c where c.customer_id=new.customer_id and c.channel='dtc';
  end if;
  return new;
end $$;

-- Serialize claims, reward eligibility and ledger writes by the same locked member.
create function public.hommio_lock_point_scope(p_customer bigint,p_sn text)
returns boolean language plpgsql set search_path='' as $$
declare owner public.hommio_point_card_claim%rowtype; claim jsonb;
begin
  perform pg_advisory_xact_lock(hashtextextended(concat_ws(':','hommio-point-card',p_customer,p_sn),0));
  if public.hommio_point_request_hash() is not null then
    claim:=public.hommio_claim_member_points(p_customer,p_sn,public.hommio_point_request_hash());
    if claim->>'state'='owned_other' then return false; end if;
  end if;
  select * into owner from public.hommio_point_card_claim c where (c.customer_id,c.sn)=(p_customer,p_sn);
  if found then
    if not exists(select from public.hommio_point_scope(p_customer,p_sn)) then return false; end if;
    perform pg_advisory_xact_lock(hashtextextended(concat_ws(':','hommio-point-member',p_customer,owner.shop_domain,owner.shopper),0));
  end if;
  return true;
end $$;

create function public.hommio_member_point_wallet(p_customer bigint,p_sn text,p_hash text)
returns jsonb language plpgsql set search_path='' as $$
declare identity record; owner public.hommio_point_card_claim%rowtype; result jsonb; pending bigint:=0; delayed bigint:=0; migrated bigint:=0; toki boolean;
begin
  if p_hash is not null then result:=public.hommio_claim_member_points(p_customer,p_sn,p_hash); end if;
  select exists(select from public.hommio_points_provider p where p.customer_id=p_customer and p.provider='toki') into toki;
  select * into identity from public.hommio_point_session(p_customer,p_sn,p_hash);
  select * into owner from public.hommio_point_card_claim c where (c.customer_id,c.sn)=(p_customer,p_sn);
  if owner.sn is null and (not toki or identity.shopper is null) then return jsonb_build_object('state','anonymous','legacyAvailable',
    case when toki then greatest(0,public.hommio_point_balance(p_customer,p_sn)) else 0 end); end if;
  if identity.shopper is null or (not toki and (owner.shop_domain,owner.shopper) is distinct from (identity.shop_domain,identity.shopper)) then
    return jsonb_build_object('state','account_required');
  end if;
  select coalesce(sum(t.amount) filter(where e.state in ('queued','verify','pending_provider')),0),
    coalesce(sum(t.amount) filter(where e.state in ('denied','rule_changed') or e.state='confirmed' and e.reward_amount is distinct from t.amount),0),
    coalesce(sum(t.amount) filter(where e.state='confirmed' and e.reward_amount=t.amount),0)
  into pending,delayed,migrated from public.hommio_toki_point_transfer t join public.hommio_toki_activity_event e on e.id=t.id
  where (t.customer_id,t.shop_domain,t.shopper)=(p_customer,identity.shop_domain,identity.shopper);
  return jsonb_build_object('state','member','legacyPending',pending,'legacyReview',delayed,'legacyTransferred',migrated);
end $$;

create function public.hommio_guard_point_ledger_claim() returns trigger language plpgsql set search_path='' as $$
declare owner public.hommio_point_card_claim%rowtype;
begin
  -- Reversals follow the original purchase intent even if an anonymous card
  -- was claimed by another account after the purchase was made.
  if new.points<0 and new.action_key='purchase_completed' and current_setting('hommio.points_order_refund',true)='true' then
    perform pg_advisory_xact_lock(hashtextextended(concat_ws(':','hommio-point-card',new.customer_id,new.sn),0));
    select * into owner from public.hommio_point_card_claim c where (c.customer_id,c.sn)=(new.customer_id,new.sn);
    if found then perform pg_advisory_xact_lock(hashtextextended(concat_ws(':','hommio-point-member',owner.customer_id,owner.shop_domain,owner.shopper),0)); end if;
    return new;
  end if;
  if not public.hommio_lock_point_scope(new.customer_id,new.sn) then
    raise exception 'Sign in with the linked points account.' using errcode='55000';
  end if;
  return new;
end $$;
create trigger hommio_member_point_ledger_guard before insert on public.hommio_point_ledger
  for each row execute function public.hommio_guard_point_ledger_claim();

-- Keep later timezone, simulation and business changes when extending existing
-- functions. The replacements target only their original card-level predicates.
do $$
declare d text; before_text text; fn regprocedure; coupon_points text;
begin
  fn:='public.hommio_card_wallet_read(text)'::regprocedure;
  d:=pg_get_functiondef(fn);
  d:=replace(d,'(select coalesce(sum(l.points), 0) from public.hommio_point_ledger l
          where l.customer_id = c.customer_id and l.sn = c.sn)','public.hommio_point_balance(c.customer_id,c.sn)');
  d:=replace(d,'''card'', to_jsonb(c),','''card'', to_jsonb(c), ''pointAccount'', jsonb_build_object(''state'',case
    when exists(select from public.hommio_point_card_claim pc where pc.customer_id=c.customer_id and pc.sn=c.sn)
      and not exists(select from public.hommio_point_scope(c.customer_id,c.sn)) then ''account_required''
    else ''anonymous'' end,''legacyAvailable'',case when c.toki and not exists(select from public.hommio_point_card_claim pc
        where pc.customer_id=c.customer_id and pc.sn=c.sn) then greatest(0,public.hommio_point_balance(c.customer_id,c.sn)) else 0 end),');
  if position('hommio_point_balance' in d)=0 then raise exception 'Unexpected wallet definition'; end if;
  execute d;

  fn:='public.hommio_card_earn_actions(text,text,text)'::regprocedure;
  d:=pg_get_functiondef(fn);
  d:=replace(d,'l.sn=p_sn','l.sn in (select public.hommio_point_scope(card.customer_id,p_sn))');
  d:=replace(d,'then e.properties->>''toki_shopper''=p_shopper else e.sn=p_sn end','then e.properties->>''toki_shopper''=p_shopper else e.sn in (select public.hommio_point_scope(card.customer_id,p_sn)) end');
  d:=replace(d,'program := coalesce(program,''hommio'');','program := coalesce(program,''hommio'');
  if program=''hommio'' and not exists(select from public.hommio_point_scope(card.customer_id,p_sn)) then
    return jsonb_build_object(''provider'',program,''state'',''account_required'',''tasks'',''[]''::jsonb);
  end if;');
  if position('hommio_point_scope' in d)=0 then raise exception 'Unexpected earn actions definition'; end if;
  execute d;

  fn:='public.hommio_monthly_open_progress(bigint,text,text,timestamptz)'::regprocedure;
  d:=replace(pg_get_functiondef(fn),'then e.sn=p_sn','then e.sn in (select public.hommio_point_scope(p_customer,p_sn))');
  if position('hommio_point_scope' in d)=0 then raise exception 'Unexpected monthly progress definition'; end if;
  execute d;

  fn:='public.hommio_settle_activity_points()'::regprocedure;
  d:=pg_get_functiondef(fn);
  d:=replace(d,'perform pg_advisory_xact_lock(hashtextextended(concat_ws('':'',''hommio-earn'',new.customer_id,new.sn,action),0));',
    'if not public.hommio_lock_point_scope(new.customer_id,new.sn) then return new; end if;');
  d:=replace(d,'and e.sn=new.sn','and e.sn in (select public.hommio_point_scope(new.customer_id,new.sn))');
  d:=replace(d,'and l.sn=new.sn','and l.sn in (select public.hommio_point_scope(new.customer_id,new.sn))');
  -- The first-tap priority check is scoped to the exact opening event, not the member group.
  if position('hommio_lock_point_scope' in d)=0 then raise exception 'Unexpected activity settlement definition'; end if;
  execute d;

  fn:='public.hommio_record_tap_earning_events()'::regprocedure;
  d:=pg_get_functiondef(fn);
  d:=replace(d,'perform pg_advisory_xact_lock(hashtextextended(concat_ws('':'',''hommio-tap'',new.customer_id,new.sn),0));',
    'if not public.hommio_lock_point_scope(new.customer_id,new.sn) then return new; end if;');
  d:=replace(d,'earned.sn=new.sn','earned.sn in (select public.hommio_point_scope(new.customer_id,new.sn))');
  d:=replace(d,'opened.sn=new.sn','opened.sn in (select public.hommio_point_scope(new.customer_id,new.sn))');
  if position('hommio_lock_point_scope' in d)=0 then raise exception 'Unexpected first tap definition'; end if;
  execute d;

  if to_regprocedure('public.hommio_settle_shopping_points()') is not null then
    d:=pg_get_functiondef('public.hommio_settle_shopping_points()'::regprocedure);
    d:=replace(d,'elsif rule.points>0','elsif public.hommio_lock_point_scope(new.customer_id,new.sn) and rule.points>0');
    d:=replace(d,'l.sn=new.sn','l.sn in (select public.hommio_point_scope(new.customer_id,new.sn))');
    d:=replace(d,'op.sn=new.sn','op.sn in (select public.hommio_point_scope(new.customer_id,new.sn))');
    d:=replace(d,'where customer_id=new.customer_id and sn=new.sn and action_key=rule.action_key;',
      'where customer_id=new.customer_id and sn in (select public.hommio_point_scope(new.customer_id,new.sn)) and action_key=rule.action_key;');
    if position('hommio_lock_point_scope' in d)=0 then raise exception 'Unexpected shopping settlement definition'; end if;
    execute d;
  end if;

  if to_regprocedure('public.hommio_record_recipe_read(text,uuid,uuid)') is not null then
    d:=pg_get_functiondef('public.hommio_record_recipe_read(text,uuid,uuid)'::regprocedure);
    d:=replace(d,'if owner_id is null then return null; end if;','if owner_id is null or not public.hommio_lock_point_scope(owner_id,p_sn) then return null; end if;');
    d:=replace(d,'e.sn=p_sn','e.sn in (select public.hommio_point_scope(owner_id,p_sn))');
    d:=replace(d,'if p_attempt is null then','if p_attempt is null then
    if exists(select from public.hommio_brand_action a where a.customer_id=owner_id and a.action_key=''complete_recipe''
      and a.max_completions_per_day is not null and (select count(*) from public.hommio_point_ledger l
        where l.customer_id=owner_id and l.sn in (select public.hommio_point_scope(owner_id,p_sn)) and l.action_key=a.action_key
        and l.points>0 and l.created_at>=date_trunc(''day'',now(),''America/New_York''))>=a.max_completions_per_day) then return null; end if;');
    if position('hommio_lock_point_scope' in d)=0 then raise exception 'Unexpected recipe settlement definition'; end if;
    execute d;
  end if;

  if to_regprocedure('public.hommio_earn_surveys(text,uuid)') is not null then
    d:=pg_get_functiondef('public.hommio_earn_surveys(text,uuid)'::regprocedure);
    d:=replace(d,'r.sn=c.sn','(case when coalesce(s.points,0)>0 then r.sn in (select public.hommio_point_scope(c.customer_id,c.sn)) else r.sn=c.sn end)');
    d:=replace(d,'e.sn=c.sn','e.sn in (select public.hommio_point_scope(c.customer_id,c.sn))');
    d:=replace(d,'where c.channel=''dtc''','where c.channel=''dtc'' and (coalesce(s.points,0)=0 or exists(select from public.hommio_point_scope(c.customer_id,c.sn)))');
    if position('hommio_point_scope' in d)=0 then raise exception 'Unexpected survey eligibility definition'; end if;
    execute d;
  end if;
  if to_regprocedure('public.hommio_submit_earn_survey(text,uuid,uuid,jsonb)') is not null then
    d:=pg_get_functiondef('public.hommio_submit_earn_survey(text,uuid,uuid,jsonb)'::regprocedure);
    d:=replace(d,'survey := public.hommio_earn_surveys(p_sn,p_id)->0;','perform public.hommio_lock_point_scope(card.customer_id,p_sn);
  survey := public.hommio_earn_surveys(p_sn,p_id)->0;');
    if position('hommio_lock_point_scope' in d)=0 then raise exception 'Unexpected survey settlement definition'; end if;
    execute d;
  end if;

  if to_regprocedure('public.hommio_issue_coupon(bigint,text,uuid,boolean)') is not null then
    d:=pg_get_functiondef('public.hommio_issue_coupon(bigint,text,uuid,boolean)'::regprocedure);
    d:=replace(d,'if magnet_key is null then return ''missing''; end if;','if magnet_key is null then return ''missing''; end if;
  perform public.hommio_lock_point_scope(p_customer,p_sn);');
    d:=replace(d,'if offer.threshold > 0 then','if offer.threshold > 0 then
    if not exists(select from public.hommio_point_scope(p_customer,p_sn)) then return ''unavailable''; end if;
    if exists(select 1 from public.fc_coupon_assignment a join public.hommio_card c on c.customer_id=a.customer_id and c.magnet_id=a.magnet_id
      where a.customer_id=p_customer and a.campaign_id=campaign.campaign_id and c.sn in (select public.hommio_point_scope(p_customer,p_sn))) then return ''unavailable''; end if;');
    d:=replace(d,'select coalesce(sum(points),0) into total from public.hommio_point_ledger where customer_id=p_customer and sn=p_sn;','total:=public.hommio_point_balance(p_customer,p_sn);');
    if position('hommio_point_balance' in d)=0 then raise exception 'Unexpected coupon balance definition'; end if;
    execute d;
  end if;
  if to_regprocedure('public.hommio_coupon_candidates(bigint,text,uuid)') is not null then
    d:=pg_get_functiondef('public.hommio_coupon_candidates(bigint,text,uuid)'::regprocedure);
    -- Match the existing threshold semantics with or without the legacy banner audience.
    coupon_points:=case when position('audience.offered' in d)>0 then
      '(c.claim_mode=''points'' or (c.claim_mode is null and not audience.offered)) and rule.points>0'
      else '(c.claim_mode=''points'' or c.claim_mode is null) and rule.points>0' end;
    before_text:=d;
    d:=replace(d,'a.magnet_id=card.magnet_id','(a.magnet_id=card.magnet_id or (('||coupon_points||')
      and a.magnet_id in (select k.magnet_id from public.hommio_card k where k.customer_id=p_customer and k.sn in (select public.hommio_point_scope(p_customer,p_sn)))))');
    if d=before_text then raise exception 'Unexpected coupon assignment definition'; end if;
    before_text:=d;
    d:=replace(d,'where (case c.claim_mode','where (not coalesce('||coupon_points||',false)
      or exists(select from public.hommio_point_scope(p_customer,p_sn))) and (case c.claim_mode');
    if d=before_text then raise exception 'Unexpected coupon eligibility definition'; end if;
    execute d;
  end if;

  if to_regprocedure('public.hommio_settle_purchase_points(bigint,text,text,text,uuid,boolean,boolean,timestamp with time zone,text[])') is not null then
    d:=pg_get_functiondef('public.hommio_settle_purchase_points(bigint,text,text,text,uuid,boolean,boolean,timestamp with time zone,text[])'::regprocedure);
    d:=replace(d,'if p_cancelled or','perform set_config(''hommio.points_order_shop'',p_shop,true);
  perform set_config(''hommio.points_order_shopper'',p_shopper,true);
  if p_cancelled or');
    d:=replace(d,'if intent.points>0 then','if intent.points>0 then
      perform set_config(''hommio.points_order_refund'',''true'',true);');
    d:=replace(d,'perform pg_advisory_xact_lock(hashtextextended(concat_ws('':'',''hommio-earn'',p_customer,intent.sn,''purchase_completed''),0));',
      'if not public.hommio_lock_point_scope(p_customer,intent.sn) then return; end if;');
    d:=replace(d,'l.sn=intent.sn','l.sn in (select public.hommio_point_scope(p_customer,intent.sn))');
    if position('hommio_lock_point_scope' in d)=0 then raise exception 'Unexpected purchase settlement definition'; end if;
    execute d;
  end if;
  if to_regprocedure('public.hommio_create_purchase_intent(text,text,uuid)') is not null then
    d:=pg_get_functiondef('public.hommio_create_purchase_intent(text,text,uuid)'::regprocedure);
    d:=replace(d,'if shopper_id !~ ''^[1-9][0-9]{0,19}$'' or shopper_id is null then return null; end if;',
      'if shopper_id !~ ''^[1-9][0-9]{0,19}$'' or shopper_id is null then return null; end if;
  if not public.hommio_lock_point_scope(c.customer_id,p_sn) then return null; end if;');
    if position('hommio_lock_point_scope' in d)=0 then raise exception 'Unexpected purchase intent definition'; end if;
    execute d;
  end if;
end $$;

-- Combine the idempotent claim and first wallet/task read in one DB request.
create function public.hommio_member_wallet_read(p_sn text,p_hash text) returns jsonb
language plpgsql set search_path='' as $$
declare c record; account jsonb; wallet jsonb;
begin
  select * into c from public.hommio_card_context(p_sn);
  if not found then return null; end if;
  if c.channel='dtc' then account:=public.hommio_member_point_wallet(c.customer_id,p_sn,p_hash); end if;
  wallet:=public.hommio_card_wallet_read(p_sn);
  return wallet||jsonb_build_object('pointAccount',account);
end $$;
create function public.hommio_member_earn_actions(p_sn text,p_hash text,p_shopper text) returns jsonb
language plpgsql set search_path='' as $$
declare c record;
begin
  select * into c from public.hommio_card_context(p_sn) where channel='dtc';
  if not found then return null; end if;
  perform public.hommio_claim_member_points(c.customer_id,p_sn,p_hash);
  return public.hommio_card_earn_actions(p_sn,p_hash,p_shopper);
end $$;

alter table public.hommio_toki_activity_event add column last_delivery_error text,add column delivery_attempts integer not null default 0,add column last_delivery_at timestamptz;

-- Reauthorization can resolve a documented definitive access rejection. Only
-- the same unsent event is retried; receipt-bearing or uncertain events are untouched.
create function public.hommio_retry_reauthorized_toki_events(p_customer bigint,p_shop text,p_shopper text)
returns void language sql set search_path='' as $$
  update public.hommio_toki_activity_event e set state='queued',next_at=now(),last_delivery_error=null
  from public.hommio_toki_activity_rule r join public.hommio_integration i on i.customer_id=r.customer_id
    and i.provider='toki' and i.status='ready' and i.toki_shop_domain=r.shop_domain
  where e.rule_id=r.id and (r.customer_id,r.shop_domain,e.shopper)=(p_customer,p_shop,p_shopper)
    and e.state='denied' and e.receipt is null and e.lease is null and e.last_delivery_error in ('HTTP_401','HTTP_403')
    and i.checked_at>e.last_delivery_at and not coalesce(i.toki_reauthorization_required,false)
$$;

-- A prior native award remains a used entitlement after a provider switch.
create function public.hommio_toki_legacy_rewards(p_customer bigint,p_shop text,p_shopper text,p_key text)
returns table(occurred timestamptz,points integer,subject text) language sql stable set search_path='' as $$
  select l.created_at,l.points,coalesce(e.properties->>'earning_subject',e.properties->>'recipe_id',
    public.hommio_earning_item_label(op.request->>2),'')
  from public.hommio_point_ledger l join public.hommio_point_card_claim c
    on (c.customer_id,c.sn)=(l.customer_id,l.sn)
  left join public.hommio_event e on e.id=l.operation_id
  left join public.hommio_list_operation op on (op.customer_id,op.sn,op.operation_id)=(l.customer_id,l.sn,l.operation_id)
  where (c.customer_id,c.shop_domain,c.shopper)=(p_customer,p_shop,p_shopper)
    and l.action_key=p_key and l.points>0
$$;

create function public.hommio_toki_survey_points(p_customer bigint,p_shopper text,p_survey uuid,p_points integer,p_cap integer)
returns integer language sql stable set search_path='' as $$
  select case when p_shopper is null or p_cap is null then greatest(0,coalesce(p_points,0))
    when coalesce(p_points,0)+coalesce((select sum((e.rule_snapshot->>'points')::integer)
      from public.hommio_toki_activity_event e join public.hommio_toki_activity_rule r on r.id=e.rule_id
      where r.customer_id=p_customer and r.shop_domain=public.hommio_toki_earning_shop(p_customer)
        and r.rule_key='survey:'||p_survey and e.shopper=p_shopper and e.state in ('queued','verify','pending_provider','confirmed')),0)
      +coalesce((select sum((e.properties->>'points_awarded')::integer) from public.hommio_event e
        join public.hommio_point_card_claim c on (c.customer_id,c.sn)=(e.customer_id,e.sn)
        where c.customer_id=p_customer and c.shop_domain=public.hommio_toki_earning_shop(p_customer)
          and c.shopper=p_shopper and e.name='complete_survey' and e.properties->>'survey_id'=p_survey::text
          and jsonb_typeof(e.properties->'points_awarded')='number'),0)<=p_cap then greatest(0,coalesce(p_points,0)) else 0 end
$$;

do $$
declare d text;
begin
  d:=pg_get_functiondef('public.hommio_toki_reserve(bigint,text,text,uuid,text)'::regprocedure);
  d:=replace(d,'declare daily_limit integer;','declare daily_limit integer; store text; historical integer;');
  d:=replace(d,'select coalesce((r.desired->>''daily'')::integer,1) into daily_limit','select (r.desired->>''daily'')::integer,r.shop_domain into daily_limit,store');
  d:=replace(d,'if p_key=''open_card'' then daily_limit:=1; end if;','if p_key in (''open_card'',''add_shopping_item'') and daily_limit is null then daily_limit:=1; end if;
  if p_key=''open_card'' then daily_limit:=1; end if;');
  d:=replace(d,'perform pg_advisory_xact_lock(hashtextextended(concat_ws('':'',''toki'',p_customer,p_shopper,p_key),0));',
    'perform pg_advisory_xact_lock(hashtextextended(concat_ws('':'',''hommio-point-member'',p_customer,store,p_shopper),0));
  perform pg_advisory_xact_lock(hashtextextended(concat_ws('':'',''toki'',p_customer,p_shopper,p_key),0));');
  d:=replace(d,'if exists(select from public.hommio_toki_action_once','if exists(select from public.hommio_toki_legacy_rewards(p_customer,store,p_shopper,p_key) h
    where p_key in (''first_nfc_tap'',''connect_shopify'') or (p_key in (''complete_recipe'',''monthly_nfc_goal'') and h.subject=p_subject)
      or (p_key=''add_shopping_item'' and h.subject=p_subject and h.occurred>=date_trunc(''day'',now(),''America/New_York''))) then return 0; end if;
  select count(*) into historical from public.hommio_toki_legacy_rewards(p_customer,store,p_shopper,p_key) h
    where h.occurred>=date_trunc(''day'',now(),''America/New_York'');
  if exists(select from public.hommio_toki_action_once');
  d:=replace(d,'if p_key in (''open_card'',''add_shopping_item'') and (select count(*)','if daily_limit is not null and historical+(select count(*)');
  if position('hommio_toki_legacy_rewards' in d)=0 or position('historical+(select' in d)=0 then raise exception 'Unexpected Toki reservation definition'; end if;
  execute d;

  d:=pg_get_functiondef('public.hommio_toki_card_action(text,text,text,text,jsonb)'::regprocedure);
  d:=replace(d,'and exists(select from public.hommio_brand_action a join public.hommio_action_def d on d.key=a.action_key
            where a.customer_id=c.customer_id and a.action_key=''first_nfc_tap''',
    'and not exists(select from public.hommio_toki_legacy_rewards(c.customer_id,public.hommio_toki_earning_shop(c.customer_id),shopper,''first_nfc_tap''))
          and exists(select from public.hommio_brand_action a join public.hommio_action_def d on d.key=a.action_key
            where a.customer_id=c.customer_id and a.action_key=''first_nfc_tap''');
  d:=replace(d,'if op is null and not exists(select from public.hommio_toki_action_once receipt',
    'if op is null and not exists(select from public.hommio_toki_legacy_rewards(c.customer_id,public.hommio_toki_earning_shop(c.customer_id),shopper,''complete_recipe'') h where h.subject=subject)
      and not exists(select from public.hommio_toki_action_once receipt');
  if position('hommio_toki_legacy_rewards' in d)=0 then raise exception 'Unexpected Toki first tap definition'; end if;
  execute d;

  d:=pg_get_functiondef('public.hommio_card_earn_actions(text,text,text)'::regprocedure);
  d:=replace(d,'union all
    select rule.rule_key,e.occurred_at',
    'union all
    select r.key,h.occurred,h.points,h.subject,''confirmed'' from rules r
      cross join lateral public.hommio_toki_legacy_rewards(card.customer_id,shop,p_shopper,r.key) h where program=''toki''
    union all
    select rule.rule_key,e.occurred_at');
  if position('hommio_toki_legacy_rewards' in d)=0 then raise exception 'Unexpected Toki task history definition'; end if;
  execute d;

  -- Paid survey completions follow the verified member even across different SNs.
  if to_regprocedure('public.hommio_toki_earn_surveys(text,uuid,text,text)') is not null then
    d:=pg_get_functiondef('public.hommio_toki_earn_surveys(text,uuid,text,text)'::regprocedure);
    d:=replace(d,'''points'',greatest(0,coalesce(s.points,0))','''points'',public.hommio_toki_survey_points(c.customer_id,who.shopper,s.id,s.points,s.max_points)');
    d:=replace(d,'r.survey_id=s.id and r.sn=c.sn','r.survey_id=s.id and case when coalesce(s.points,0)>0 and who.shopper is not null
      then r.toki_shopper=who.shopper or (r.toki_shopper is null and exists(select from public.hommio_point_card_claim claim
        where claim.customer_id=c.customer_id and claim.shop_domain=public.hommio_toki_earning_shop(c.customer_id)
          and claim.sn=r.sn and claim.shopper=who.shopper)) else r.sn=c.sn end');
    if position('hommio_point_card_claim' in d)=0 then raise exception 'Unexpected Toki survey eligibility definition'; end if;
    execute d;
  end if;
  d:=pg_get_functiondef('public.hommio_toki_capture_event()'::regprocedure);
  d:=replace(d,'if tg_table_name=''hommio_event'' then','if tg_table_name=''hommio_event'' then
   if coalesce((new.properties->>''points_requested'')::integer,0)<=0 then return new; end if;');
  if position('points_requested' in d)=0 then raise exception 'Unexpected Toki survey capture definition'; end if;
  execute d;
  if to_regprocedure('public.hommio_submit_toki_survey(text,uuid,uuid,jsonb,text,text,text)') is not null then
    d:=pg_get_functiondef('public.hommio_submit_toki_survey(text,uuid,uuid,jsonb,text,text,text)'::regprocedure);
    d:=replace(d,'perform pg_advisory_xact_lock(hashtextextended(concat_ws('':'',''hommio_survey'',card.customer_id,p_sn,p_id),0));',
      'if paid then perform pg_advisory_xact_lock(hashtextextended(concat_ws('':'',''hommio-point-member'',card.customer_id,public.hommio_toki_earning_shop(card.customer_id),session_shopper),0)); end if;
  perform pg_advisory_xact_lock(hashtextextended(concat_ws('':'',''hommio_survey'',card.customer_id,
        case when paid then session_shopper else p_sn end,p_id),0));');
    if position('case when paid then session_shopper' in d)=0 then raise exception 'Unexpected Toki survey lock definition'; end if;
    execute d;
  end if;
end $$;

-- Return provider status only for the currently verified member and store.
create function public.hommio_toki_task_delivery(p_customer bigint,p_shop text,p_shopper text)
returns table(key text,delivery text,error_code text,amount numeric,state text) language sql stable set search_path='' as $$
  select distinct on (r.rule_key) r.rule_key,
    case when e.state='confirmed' and e.reward_amount is null then 'verifying'
      when e.state='confirmed' and e.reward_amount=0 then 'no_reward'
      when e.state='confirmed' then 'credited'
      when e.state='denied' or e.state='rule_changed' then 'failed'
      when e.state='pending_provider' then 'approval'
      when e.occurred_at<now()-interval '10 minutes' then 'reviewing'
      when e.state='verify' then 'verifying' else 'queued' end,
    e.last_delivery_error,e.reward_amount,e.state
  from public.hommio_toki_activity_event e join public.hommio_toki_activity_rule r on r.id=e.rule_id
  where (r.customer_id,r.shop_domain,e.shopper)=(p_customer,p_shop,p_shopper)
    and r.rule_key in ('first_nfc_tap','open_card','connect_shopify','monthly_nfc_goal','add_shopping_item','complete_recipe','purchase_completed')
    and (r.rule_key not in ('open_card','add_shopping_item','monthly_nfc_goal') or e.occurred_at>=
      case when r.rule_key='monthly_nfc_goal' then date_trunc('month',now(),'America/New_York') else date_trunc('day',now(),'America/New_York') end)
  order by r.rule_key,case when e.state in ('queued','verify','pending_provider') then 0 else 1 end,e.occurred_at desc,e.id desc
$$;

create or replace function public.hommio_member_earn_actions(p_sn text,p_hash text,p_shopper text) returns jsonb
language plpgsql set search_path='' as $$
declare c record; model jsonb; tasks jsonb; shop text; identity jsonb;
begin
  select * into c from public.hommio_card_context(p_sn) where channel='dtc';
  if not found then return null; end if;
  perform public.hommio_claim_member_points(c.customer_id,p_sn,p_hash);
  model:=public.hommio_card_earn_actions(p_sn,p_hash,p_shopper);
  if model->>'provider'<>'toki' or model->>'state'<>'ready' or p_shopper is null then return model; end if;
  identity:=public.hommio_toki_identity(c.customer_id,p_sn,p_hash);
  if identity->>'shopper' is distinct from p_shopper then return model; end if;
  shop:=identity->>'shop';
  with delivery as materialized (select * from public.hommio_toki_task_delivery(c.customer_id,shop,p_shopper)),
  current_tasks as (select t, d.delivery,d.error_code,d.amount
    from jsonb_array_elements(model->'tasks') t left join delivery d on d.key=t->>'key'),
  merged as (select t||jsonb_strip_nulls(jsonb_build_object('deliveryStatus',delivery,'errorCode',error_code,'confirmedPoints',amount))||
      case when delivery='verifying' and amount is null and t->>'state' in ('completed','limited') then jsonb_build_object('state','pending')
        when delivery='failed' and t->>'state'='available' then jsonb_build_object('state','failed')
        when delivery='no_reward' and t->>'state' in ('completed','limited') then jsonb_build_object('state','failed') else '{}'::jsonb end item
    from current_tasks
    union all select jsonb_strip_nulls(jsonb_build_object('key',d.key,'state','failed','deliveryStatus',d.delivery,'errorCode',d.error_code))
      from delivery d join public.hommio_brand_action a on a.customer_id=c.customer_id and a.action_key=d.key and a.enabled
      where d.delivery='failed' and not exists(select from current_tasks x where x.t->>'key'=d.key))
  select coalesce(jsonb_agg(item),'[]'::jsonb) into tasks from merged;
  return model||jsonb_build_object('tasks',tasks);
end $$;
-- A terminal result or uncertain write is never changed into a new operation.
create function public.hommio_finish_toki_event_diagnosed(p_id uuid,p_lease uuid,p_state text,p_receipt text,p_reward_amount numeric,p_error text)
returns void language plpgsql set search_path='' as $$
declare changed integer;
begin
  update public.hommio_toki_activity_event e set last_delivery_error=p_error,delivery_attempts=e.delivery_attempts+1,last_delivery_at=clock_timestamp()
  where e.id=p_id and e.lease=p_lease and (e.state<>'confirmed' or (p_state='confirmed' and e.receipt=p_receipt));
  get diagnostics changed=row_count;
  perform public.hommio_finish_toki_event(p_id,p_lease,p_state,p_receipt,p_reward_amount);
  if changed=1 and p_state='confirmed' and p_receipt is not null then
    -- Close the one-use transfer activity after an exact confirmed credit.
    update public.hommio_toki_activity_rule r set desired=jsonb_set(r.desired,'{enabled}','false'),
      version=r.version+1,sync_status='pending',next_at=now()
    from public.hommio_toki_activity_event e join public.hommio_toki_point_transfer t on t.id=e.id
    where e.id=p_id and e.rule_id=r.id and e.state='confirmed' and e.receipt=p_receipt and e.reward_amount=t.amount
      and r.desired->>'enabled'='true';
  end if;
end $$;

revoke all on function public.hommio_point_session(bigint,text,text),public.hommio_point_request_hash(),public.hommio_point_scope(bigint,text),
  public.hommio_point_balance(bigint,text),public.hommio_queue_legacy_points(bigint,text,text),public.hommio_claim_member_points(bigint,text,text),
  public.hommio_lock_point_scope(bigint,text),public.hommio_member_point_wallet(bigint,text,text),public.hommio_guard_point_ledger_claim(),
  public.hommio_member_wallet_read(text,text),public.hommio_member_earn_actions(text,text,text),
  public.hommio_record_shopify_connection(),
  public.hommio_toki_legacy_rewards(bigint,text,text,text),public.hommio_toki_task_delivery(bigint,text,text),
  public.hommio_toki_survey_points(bigint,text,uuid,integer,integer),
  public.hommio_retry_reauthorized_toki_events(bigint,text,text),
  public.hommio_finish_toki_event_diagnosed(uuid,uuid,text,text,numeric,text) from public,anon,authenticated;
grant execute on function public.hommio_point_session(bigint,text,text),public.hommio_point_request_hash(),public.hommio_point_scope(bigint,text),
  public.hommio_point_balance(bigint,text),public.hommio_queue_legacy_points(bigint,text,text),public.hommio_claim_member_points(bigint,text,text),
  public.hommio_lock_point_scope(bigint,text),public.hommio_member_point_wallet(bigint,text,text),public.hommio_guard_point_ledger_claim(),
  public.hommio_member_wallet_read(text,text),public.hommio_member_earn_actions(text,text,text),
  public.hommio_record_shopify_connection(),
  public.hommio_toki_legacy_rewards(bigint,text,text,text),public.hommio_toki_task_delivery(bigint,text,text),
  public.hommio_toki_survey_points(bigint,text,uuid,integer,integer),
  public.hommio_retry_reauthorized_toki_events(bigint,text,text),
  public.hommio_finish_toki_event_diagnosed(uuid,uuid,text,text,numeric,text) to service_role;
notify pgrst,'reload schema';
