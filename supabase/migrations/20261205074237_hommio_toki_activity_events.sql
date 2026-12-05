-- Desired rules and delivery receipts live per store. Only TOKI owns balances.
create table public.hommio_toki_activity_rule (
 id uuid primary key default gen_random_uuid(), customer_id bigint not null references public.customer(id) on delete cascade,
 shop_domain text not null, rule_key text not null, desired jsonb not null, version bigint not null default 1,
 synced_version bigint, external_id text, attempted_version bigint, attempted_desired jsonb,
 lease uuid, next_at timestamptz not null default now(), sync_status text not null default 'pending',
 unique(customer_id,shop_domain,rule_key),unique(customer_id,shop_domain,external_id)
);
create index hommio_toki_rule_due on public.hommio_toki_activity_rule(next_at) where sync_status<>'ready';
create table public.hommio_toki_activity_event (
 id uuid primary key default gen_random_uuid(),rule_id uuid not null references public.hommio_toki_activity_rule(id) on delete cascade,
 rule_version bigint not null, rule_snapshot jsonb not null, operation_id uuid not null, shopper text not null, subject text not null,
 occurred_at timestamptz not null, activity_id text, lease uuid, next_at timestamptz not null default now(),
 state text not null default 'queued' check(state in ('queued','verify','confirmed','pending_provider','denied','rule_changed')),
 receipt text,unique(rule_id,operation_id)
);
create index hommio_toki_event_due on public.hommio_toki_activity_event(next_at) where state in ('queued','verify','pending_provider');
create index hommio_toki_event_review on public.hommio_toki_activity_event(rule_id) where state='rule_changed';
create index hommio_toki_event_rule_backlog on public.hommio_toki_activity_event(rule_id,rule_version) where state in ('queued','verify');
alter table public.hommio_toki_activity_rule enable row level security;
alter table public.hommio_toki_activity_event enable row level security;
revoke all on public.hommio_toki_activity_rule,public.hommio_toki_activity_event from public,anon,authenticated;
grant select,insert,update,delete on public.hommio_toki_activity_rule,public.hommio_toki_activity_event to service_role;

create function public.hommio_toki_want_rule(p_customer bigint,p_key text,p_title text,p_enabled boolean,p_rate integer,p_daily integer,p_max integer)
returns void language sql set search_path='' as $$
 insert into public.hommio_toki_activity_rule as r(customer_id,shop_domain,rule_key,desired)
 select p_customer,i.toki_shop_domain,p_key,jsonb_build_object('ruleKey',p_key,'title',p_title,'points',greatest(coalesce(p_rate,0),0),
   'enabled',p_enabled and coalesce(p_rate,0)>0,'daily',p_daily,'maxPoints',p_max)
 from public.hommio_integration i join public.customer_shopify_config s on s.customer_id=i.customer_id and s.shop_domain=i.toki_shop_domain and s.status='active'
 where i.customer_id=p_customer and i.provider='toki' and i.status='ready' and
   ((p_enabled and p_rate>0) or exists(select from public.hommio_toki_activity_rule owned
    where (owned.customer_id,owned.shop_domain,owned.rule_key)=(p_customer,i.toki_shop_domain,p_key)))
 on conflict(customer_id,shop_domain,rule_key) do update set desired=excluded.desired,version=r.version+1,
 sync_status='pending',next_at=case when r.lease is null then now() else r.next_at end where r.desired<>excluded.desired
$$;

create function public.hommio_toki_rule_changed() returns trigger language plpgsql set search_path='' as $$
begin
 if tg_table_name='hommio_survey' then
   if new.channel='dtc' then
     perform public.hommio_toki_want_rule(new.customer_id,'survey:'||new.id,new.title,coalesce(new.lifecycle_state,'scheduled')='scheduled',
       new.points,null,new.max_points);
   end if;
 elsif coalesce(new.earning_points_published_at,new.shopping_points_published_at) is not null and new.action_key in
 ('add_shopping_item','open_card','click_recommended_product','purchase_cta_click','complete_recipe','connect_shopify','first_nfc_tap','monthly_nfc_goal') then
   perform public.hommio_toki_want_rule(new.customer_id,new.action_key,coalesce((select label from public.hommio_action_def where key=new.action_key),new.action_key),
     new.enabled,new.points,new.max_completions_per_day,null);
 end if;
 return new;
end $$;
create trigger hommio_toki_action_published after insert or update of points,enabled,max_completions_per_day,earning_points_published_at,shopping_points_published_at
 on public.hommio_brand_action for each row execute function public.hommio_toki_rule_changed();
create trigger hommio_toki_survey_published after insert or update of points,max_points,title,lifecycle_state
 on public.hommio_survey for each row execute function public.hommio_toki_rule_changed();

create function public.hommio_toki_queue_brand_rules(p_customer bigint) returns void language plpgsql set search_path='' as $$
begin
 perform public.hommio_toki_want_rule(a.customer_id,a.action_key,d.label,a.enabled,a.points,a.max_completions_per_day,null)
 from public.hommio_brand_action a join public.hommio_action_def d on d.key=a.action_key and d.active where a.customer_id=p_customer
  and a.enabled and coalesce(a.earning_points_published_at,a.shopping_points_published_at) is not null and a.action_key in
 ('add_shopping_item','open_card','click_recommended_product','purchase_cta_click','complete_recipe','connect_shopify','first_nfc_tap','monthly_nfc_goal');
 perform public.hommio_toki_want_rule(s.customer_id,'survey:'||s.id,s.title,true,s.points,null,s.max_points) from public.hommio_survey s
 where s.customer_id=p_customer and s.channel='dtc' and coalesce(s.lifecycle_state,'scheduled')='scheduled' and s.points>0;
end $$;
create function public.hommio_toki_program_connected() returns trigger language plpgsql set search_path='' as $$
begin
 if new.provider='toki' and new.status='ready' then perform public.hommio_toki_queue_brand_rules(new.customer_id);end if;
 return new;
end $$;
create trigger hommio_toki_activity_connect after insert or update of status,toki_shop_domain on public.hommio_integration
 for each row execute function public.hommio_toki_program_connected();

create function public.hommio_claim_toki_rule(p_customer bigint default null)
returns table(id uuid,customer_id bigint,shop_domain text,rule_key text,desired jsonb,version bigint,lease uuid,external_id text,verify_only boolean,secret_ref text)
language sql set search_path='' as $$
 with candidate as (select r.id,i.secret_ref,coalesce(r.attempted_version,backlog.rule_version,r.version) as target_version,
 coalesce(r.attempted_desired,backlog.rule_snapshot,r.desired) as target_desired from public.hommio_toki_activity_rule r
 join public.hommio_integration i on i.customer_id=r.customer_id and i.provider='toki' and i.status='ready' and i.toki_shop_domain=r.shop_domain
 join public.customer_shopify_config s on s.customer_id=r.customer_id and s.status='active' and s.shop_domain=r.shop_domain
 left join lateral (select e.rule_version,e.rule_snapshot from public.hommio_toki_activity_event e where e.rule_id=r.id and e.state='queued'
   and e.rule_version>coalesce(r.synced_version,0) order by e.rule_version limit 1) backlog on true
 where r.sync_status<>'ready' and r.next_at<=now() and (p_customer is null or r.customer_id=p_customer)
 and not exists(select from public.hommio_toki_activity_event e where e.rule_id=r.id and e.rule_version=r.synced_version
   and (e.state='queued' or (e.state='verify' and e.lease is not null and e.next_at>now())))
 order by r.next_at,r.id limit 1 for update of r skip locked)
 update public.hommio_toki_activity_rule r set lease=gen_random_uuid(),next_at=now()+interval '2 minutes',sync_status='syncing' from candidate c where r.id=c.id
 returning r.id,r.customer_id,r.shop_domain,r.rule_key,c.target_desired,c.target_version,r.lease,r.external_id,
   r.attempted_version is not null,c.secret_ref
$$;
create function public.hommio_toki_rule_mark_write(p_id uuid,p_lease uuid,p_version bigint)
returns boolean language sql set search_path='' as $$
 with updated as(update public.hommio_toki_activity_rule r set attempted_version=p_version,
 attempted_desired=case when r.version=p_version then r.desired else (select e.rule_snapshot from public.hommio_toki_activity_event e
   where e.rule_id=r.id and e.rule_version=p_version and e.state='queued' limit 1) end
 where r.id=p_id and r.lease=p_lease and r.attempted_version is null
 and (r.version=p_version or exists(select from public.hommio_toki_activity_event e where e.rule_id=r.id and e.rule_version=p_version and e.state='queued'))
 and exists(select from public.hommio_integration i join public.customer_shopify_config s on s.customer_id=i.customer_id and s.shop_domain=i.toki_shop_domain and s.status='active'
 where i.customer_id=r.customer_id and i.provider='toki' and i.status='ready' and i.toki_shop_domain=r.shop_domain)
 and not exists(select from public.hommio_toki_activity_event e where e.rule_id=r.id and e.rule_version=r.synced_version
   and (e.state='queued' or (e.state='verify' and e.next_at>now() and e.lease is not null)))
 returning 1) select exists(select from updated)
$$;
create function public.hommio_finish_toki_rule(p_id uuid,p_lease uuid,p_version bigint,p_external text,p_ok boolean,p_rejected boolean)
returns void language sql set search_path='' as $$
 update public.hommio_toki_activity_rule r set lease=null,external_id=coalesce(p_external,external_id),
 synced_version=case when p_ok then p_version else synced_version end,
 attempted_version=case when p_ok or p_rejected then null else attempted_version end,
 attempted_desired=case when p_ok or p_rejected then null else attempted_desired end,
 sync_status=case when p_ok and r.version=p_version then 'ready' when p_ok then 'pending'
   when r.attempted_version is not null and not p_rejected then 'verify' else 'retry' end,
 next_at=case when r.version<>p_version and (p_ok or r.attempted_version is null) then now() else now()+interval '2 minutes' end
 where r.id=p_id and r.lease=p_lease
$$;

create function public.hommio_toki_capture_event() returns trigger language plpgsql set search_path='' as $$
declare key text; shopper_id text; object_ref text; op uuid; occurred timestamptz;
begin
 if current_setting('hommio.toki_activity_delivery',true) is distinct from 'native' then return new;end if;
 if tg_table_name='hommio_event' then
   key:='survey:'||(new.properties->>'survey_id');shopper_id:=new.properties->>'toki_shopper';
   op:=(new.properties->>'operation_id')::uuid;object_ref:=new.properties->>'survey_id';occurred:=new.occurred_at;
 else
   key:=new.action_key;shopper_id:=new.shopper;op:=new.operation_id;object_ref:=new.subject;occurred:=new.created_at;
   if key='add_shopping_item' then object_ref:=current_setting('hommio.toki_action_subject',true);end if;
   if key in ('open_card','first_nfc_tap','monthly_nfc_goal','click_recommended_product','purchase_cta_click') then
     occurred:=coalesce((select e.occurred_at from public.hommio_event e where e.id=op and e.customer_id=new.customer_id
       and e.channel='dtc' and e.properties->>'toki_shopper'=shopper_id),occurred);
   end if;
 end if;
 if nullif(shopper_id,'') is not null and op is not null then
   insert into public.hommio_toki_activity_event(rule_id,rule_version,rule_snapshot,operation_id,shopper,subject,occurred_at,state)
   select r.id,r.version,r.desired,op,shopper_id,coalesce(object_ref,''),occurred,
     case when r.sync_status='unsupported' then 'rule_changed' else 'queued' end from public.hommio_toki_activity_rule r
    join public.hommio_integration i on i.customer_id=r.customer_id and i.provider='toki' and i.status='ready' and i.toki_shop_domain=r.shop_domain
    join public.customer_shopify_config s on s.customer_id=r.customer_id and s.status='active' and s.shop_domain=r.shop_domain
    where r.customer_id=new.customer_id and r.rule_key=key and r.desired->>'enabled'='true' for share of r
    on conflict(rule_id,operation_id) do nothing;
 end if;return new;
end $$;
create trigger hommio_toki_action_occurrence after insert on public.hommio_toki_action_once for each row execute function public.hommio_toki_capture_event();
create trigger hommio_toki_survey_occurrence after insert on public.hommio_event for each row
 when (new.name='complete_survey' and new.channel='dtc' and new.properties->>'toki_shopper' is not null and new.properties ? 'operation_id')
 execute function public.hommio_toki_capture_event();

create function public.hommio_claim_toki_event(p_customer bigint default null,p_key text default null,p_op uuid default null)
returns table(id uuid,customer_id bigint,shop_domain text,rule_key text,operation_id uuid,shopper text,subject text,occurred_at timestamptz,activity_id text,
 lease uuid,verify_only boolean,receipt text,secret_ref text)
language sql set search_path='' as $$
 with candidate as(select e.id,r.customer_id,r.shop_domain,r.rule_key,r.external_id,i.secret_ref from public.hommio_toki_activity_event e
 join public.hommio_toki_activity_rule r on r.id=e.rule_id
 join public.hommio_integration i on i.customer_id=r.customer_id and i.provider='toki' and i.status='ready' and i.toki_shop_domain=r.shop_domain
 join public.customer_shopify_config s on s.customer_id=r.customer_id and s.status='active' and s.shop_domain=r.shop_domain
 where e.state in ('queued','verify','pending_provider') and e.next_at<=now()
 and (e.state<>'queued' or (r.synced_version=e.rule_version and r.attempted_version is null and r.external_id is not null))
 and (p_customer is null or r.customer_id=p_customer) and (p_key is null or r.rule_key=p_key) and (p_op is null or e.operation_id=p_op)
 order by e.next_at,e.id limit 1 for update of e skip locked)
 update public.hommio_toki_activity_event e set lease=gen_random_uuid(),next_at=now()+interval '2 minutes',activity_id=coalesce(e.activity_id,c.external_id)
 from candidate c where c.id=e.id returning e.id,c.customer_id,c.shop_domain,c.rule_key,e.operation_id,e.shopper,e.subject,e.occurred_at,e.activity_id,
 e.lease,e.state<>'queued',e.receipt,c.secret_ref
$$;
create function public.hommio_toki_event_mark_send(p_id uuid,p_lease uuid) returns boolean language sql set search_path='' as $$
 with updated as(update public.hommio_toki_activity_event e set state='verify' from public.hommio_toki_activity_rule r
 where e.id=p_id and e.lease=p_lease and e.state='queued' and r.id=e.rule_id and r.synced_version=e.rule_version and r.attempted_version is null
 and exists(select from public.hommio_integration i join public.customer_shopify_config s on s.customer_id=i.customer_id and s.shop_domain=i.toki_shop_domain and s.status='active'
 where i.customer_id=r.customer_id and i.provider='toki' and i.status='ready' and i.toki_shop_domain=r.shop_domain)
 returning 1) select exists(select from updated)
$$;
create function public.hommio_finish_toki_event(p_id uuid,p_lease uuid,p_state text,p_receipt text) returns void language sql set search_path='' as $$
 update public.hommio_toki_activity_event set state=p_state,receipt=coalesce(p_receipt,receipt),lease=null,
 next_at=now()+case when p_state in ('verify','pending_provider') then interval '15 minutes' else interval '2 minutes' end
 where id=p_id and lease=p_lease
$$;
-- The evidence gate keeps a unique operation and one-time object evidence. TOKI applies earning rates and completion limits.
alter function public.hommio_toki_reserve(bigint,text,text,uuid,text) rename to hommio_toki_legacy_reserve;
create function public.hommio_toki_reserve(p_customer bigint,p_shopper text,p_key text,p_op uuid,p_subject text)
returns integer language plpgsql set search_path='' as $$
begin
 if current_setting('hommio.toki_activity_delivery',true) is distinct from 'native' then
   return public.hommio_toki_legacy_reserve(p_customer,p_shopper,p_key,p_op,p_subject);
 end if;
 if not exists(select from public.hommio_toki_activity_rule r join public.hommio_integration i on
   i.customer_id=r.customer_id and i.provider='toki' and i.status='ready' and i.toki_shop_domain=r.shop_domain
   where r.customer_id=p_customer and r.rule_key=p_key and r.desired->>'enabled'='true') then return 0;end if;
 perform pg_advisory_xact_lock(hashtextextended(concat_ws(':','toki',p_customer,p_shopper,p_key),0));
 if exists(select from public.hommio_toki_action_once where customer_id=p_customer and shopper=p_shopper and action_key=p_key
   and subject=p_subject and (p_key in ('complete_recipe','connect_shopify','first_nfc_tap','monthly_nfc_goal') or
   (p_key in ('click_recommended_product','purchase_cta_click') and created_at>=date_trunc('day',now(),'UTC')))) then return 0;end if;
 insert into public.hommio_toki_action_once(customer_id,shopper,action_key,operation_id,subject) values(p_customer,p_shopper,p_key,p_op,p_subject)
  on conflict do nothing;
 return case when found then 1 else 0 end;
end $$;
-- Existing servers may still use the original RPC during a rolling deploy. These
-- entry points opt only the new server transaction into custom-activity delivery.
create function public.hommio_toki_native_card_action(p_sn text,p_hash text,p_shopper text,p_kind text,p_data jsonb)
returns jsonb language plpgsql set search_path='' as $$
begin
 perform set_config('hommio.toki_activity_delivery','native',true);
 if p_kind='shopping' then perform set_config('hommio.toki_action_subject',p_data->>'id',true);end if;
 return public.hommio_toki_card_action(p_sn,p_hash,p_shopper,p_kind,p_data);
end $$;
create function public.hommio_submit_native_toki_survey(p_sn text,p_id uuid,p_operation uuid,p_answers jsonb,p_hash text,p_shopper text,p_tier text)
returns jsonb language plpgsql set search_path='' as $$
begin
 perform set_config('hommio.toki_activity_delivery','native',true);
 return public.hommio_submit_toki_survey(p_sn,p_id,p_operation,p_answers,p_hash,p_shopper,p_tier);
end $$;

-- Queue published configurations only. Historical customer actions never enter the outbox.
select public.hommio_toki_queue_brand_rules(customer_id) from public.hommio_integration where provider='toki' and status='ready';

create function public.hommio_toki_unsupported_rule(p_id uuid,p_lease uuid,p_version bigint) returns void language plpgsql set search_path='' as $$
begin
 update public.hommio_toki_activity_rule set lease=null,
  sync_status=case when version=p_version then 'unsupported' else 'pending' end,
  next_at=case when version=p_version then 'infinity'::timestamptz else now() end
 where id=p_id and lease=p_lease and attempted_version is null;
 if found then
   update public.hommio_toki_activity_event set state='rule_changed',lease=null where rule_id=p_id and rule_version=p_version and state='queued';
 end if;
end
$$;

create function public.hommio_toki_activity_status(p_customer bigint) returns jsonb language sql stable set search_path='' as $$
 with rules as (select r.id,r.sync_status,case when r.rule_key like 'survey:%' then 'complete_survey' else r.rule_key end as key
   from public.hommio_toki_activity_rule r join public.hommio_integration i on i.customer_id=r.customer_id and i.provider='toki'
    and i.status='ready' and i.toki_shop_domain=r.shop_domain join public.customer_shopify_config s on s.customer_id=i.customer_id
    and s.shop_domain=i.toki_shop_domain and s.status='active' where r.customer_id=p_customer),
 worst as (select distinct on(key) key,sync_status from rules order by key,
   array_position(array['unsupported','verify','retry','pending','syncing','ready'],sync_status))
 select jsonb_build_object('rules',coalesce((select jsonb_object_agg(key,sync_status) from worst),'{}'::jsonb),
   'eventsToReview',(select count(*) from public.hommio_toki_activity_event e join rules r on r.id=e.rule_id where e.state='rule_changed'))
$$;

do $$ declare f regprocedure; begin
 for f in select p.oid::regprocedure from pg_proc p where p.pronamespace='public'::regnamespace and p.proname in (
 'hommio_toki_want_rule','hommio_toki_rule_changed','hommio_toki_queue_brand_rules','hommio_toki_program_connected','hommio_claim_toki_rule',
 'hommio_toki_rule_mark_write','hommio_finish_toki_rule','hommio_toki_capture_event','hommio_claim_toki_event','hommio_toki_event_mark_send','hommio_finish_toki_event','hommio_toki_reserve','hommio_toki_native_card_action','hommio_submit_native_toki_survey','hommio_toki_unsupported_rule','hommio_toki_activity_status') loop
 execute format('revoke all on function %s from public,anon,authenticated',f);
 execute format('grant execute on function %s to service_role',f);
 end loop;
end $$;
