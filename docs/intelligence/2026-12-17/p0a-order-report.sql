-- Install in the isolated stack only. The demo source definition and brand reporting basis are separate fixtures.
begin;
create or replace view hi.shop_order_reporting_basis as
select s.customer_id,s.channel,s.scope_id,s.store_ref,c.id as connection_id,c.generation,
 cap.id as capability_id,d.id as definition_id,greatest(c.valid_from,first_grant.observed_at,d.valid_from) as starts_at,
 least(c.expires_at,cap.valid_until,d.retired_at) as ends_at,first_grant.id as window_id,d.ttl as retention,first_grant.observed_at as window_since,s.account_ref
from hi.scope s
cross join lateral (select * from hi.connection c where (c.customer_id,c.channel,c.scope_id,c.platform,c.account_ref)=
 (s.customer_id,s.channel,s.scope_id,'shopify',s.account_ref) and c.valid_from<=statement_timestamp() order by c.generation desc limit 1) c
cross join lateral (select * from hi.capability a where (a.customer_id,a.channel,a.scope_id,a.connection_id,a.capability)=
 (s.customer_id,s.channel,s.scope_id,c.id,'order_reporting_demo') and a.observed_at<=statement_timestamp() order by a.observed_at desc limit 1) cap
cross join lateral (
 select h.id,h.observed_at from (
   select a.id,a.observed_at,a.revision,lag(a.revision) over w as previous_revision,
    lag(a.status='ready' and a.request_scope @> array['read_orders']) over w as previous_ready,lag(a.valid_until) over w as previous_end
   from hi.capability a where (a.customer_id,a.channel,a.scope_id,a.connection_id,a.capability)=
     (s.customer_id,s.channel,s.scope_id,c.id,'order_reporting_demo') and a.observed_at<=cap.observed_at
   window w as (order by a.observed_at)
 ) h where h.previous_ready is distinct from true or h.previous_revision<>h.revision-1 or h.previous_end<h.observed_at
 order by h.observed_at desc limit 1
) first_grant
join hi.definition d on (d.customer_id,d.channel,d.scope_id,d.domain,d.namespace,d.code,d.version)=
 (s.customer_id,s.channel,s.scope_id,'event','shopify.order','order_state',1)
where s.channel='dtc' and s.scope_kind='store' and s.provider='shopify' and s.state='active' and c.revoked_at is null
 and c.grants_list @> array['read_orders'] and (c.expires_at is null or c.expires_at>statement_timestamp())
 and cap.status='ready' and cap.request_scope @> array['read_orders'] and cap.valid_until>statement_timestamp()
 and d.schema_spec->>'environment'='demo' and d.allowed_uses @> array['order_reporting']
 and d.valid_from<=statement_timestamp() and (d.retired_at is null or d.retired_at>statement_timestamp());

create or replace function hi.shop_order_cut(brand bigint,scope uuid,order_id text)
returns boolean language sql stable set search_path='' as $$
 select exists(select from hi.tombstone t where (t.customer_id,t.channel,t.scope_id,t.purpose)=(brand,'dtc',scope,'order_reporting')
   and t.target_digest=extensions.digest('shopify/order/'||order_id,'sha256') and t.cut_at<=statement_timestamp());
$$;
revoke all on function hi.shop_order_cut(bigint,uuid,text) from public,anon,authenticated,service_role;

create or replace function public.hommio_observe_shop_order(p_customer bigint,p_shop text,p_order jsonb)
returns text language plpgsql security definer set search_path='' as $$
declare basis hi.shop_order_reporting_basis; seen timestamptz; src_time timestamptz; payload jsonb; hash bytea; business_key text; rec hi.receipt; amounts jsonb:=p_order->'amounts'; is_new boolean;
begin
 select * into strict basis from hi.shop_order_reporting_basis where customer_id=p_customer and store_ref=p_shop;
 if amounts is not null then
  if not hi.valid_order_amounts(amounts) then return 'invalid';end if;
  p_order:=p_order-'amounts';
 end if;
 if jsonb_typeof(p_order) is distinct from 'object' or not(p_order ?& array['orderId','sourceAt','customerId','status','cancelled','lines'])
 or p_order-array['orderId','sourceAt','customerId','status','cancelled','lines']<>'{}'::jsonb
 or (p_order->>'orderId' ~ '^[1-9][0-9]{0,19}$') is not true
 or (p_order->>'customerId' is not null and p_order->>'customerId' !~ '^[1-9][0-9]{0,19}$')
 or jsonb_typeof(p_order->'cancelled') not in ('null','boolean') or jsonb_typeof(p_order->'lines') not in ('null','array')
 or (p_order->>'status' in ('unknown','pending','authorized','partially_paid','paid','partially_refunded','refunded','voided','expired')) is not true
 then return 'invalid'; end if;
 if jsonb_typeof(p_order->'lines')='array' then
  if exists(select from jsonb_array_elements(p_order->'lines') l where jsonb_typeof(l)<>'object' or not(l ?& array['id','product','variant','quantity'])
   or l-array['id','product','variant','quantity']<>'{}'::jsonb or (l->>'id' ~ '^[1-9][0-9]{0,19}$') is not true
   or (l->>'product' is not null and l->>'product' !~ '^[1-9][0-9]{0,19}$')
   or (l->>'variant' is not null and l->>'variant' !~ '^[1-9][0-9]{0,19}$') or jsonb_typeof(l->'quantity')<>'number'
   or l->>'quantity' !~ '^[0-9]{1,16}$')
   or exists(select from jsonb_array_elements(p_order->'lines') l group by l->>'id' having count(*)>1) then return 'invalid'; end if;
 end if;
 if hi.shop_order_cut(p_customer,basis.scope_id,p_order->>'orderId') then return 'unavailable'; end if;
 src_time:=(p_order->>'sourceAt')::timestamptz;
 seen:=clock_timestamp();
 if src_time>seen and src_time<=seen+interval '5 minutes' and basis.ends_at>src_time then return 'retry_later';end if;
 if src_time is null or src_time<basis.starts_at or src_time>seen or basis.ends_at<=seen then return 'outside_window'; end if;
 payload:=(p_order-'sourceAt')||jsonb_build_object('connection',basis.connection_id,'capability',basis.capability_id);
 hash:=extensions.digest(payload::text,'sha256');
 -- Keep the actual capability on the fact, and use the continuous window for the idempotency key.
 business_key:=(p_order->>'orderId')||'/'||encode(extensions.digest(
   (payload||jsonb_build_object('capability',basis.window_id))::text,'sha256'),'hex');
 insert into hi.receipt(customer_id,channel,scope_id,source_kind,source_key,source_revision,occurred_at,received_at,schema_version,
 environment,digest,actor_epoch,purpose,expires_at,producer_kind,origin_action_ref,origin_system)
 values(p_customer,'dtc',basis.scope_id,'shop_order_state',business_key,
 (extract(epoch from src_time)*1000000)::bigint,src_time,seen,1,'demo',hash,basis.generation,'order_reporting',coalesce(seen+basis.retention,basis.ends_at),'external',p_order->>'orderId','shopify')
 on conflict(customer_id,channel,scope_id,environment,source_kind,source_key,source_revision) do nothing returning * into rec;
 is_new:=found;
 if not is_new then
   if amounts is null then return 'duplicate';end if;
   select * into strict rec from hi.receipt r where (r.customer_id,r.channel,r.scope_id,r.environment,r.source_kind,r.source_key,r.source_revision)=
    (p_customer,'dtc',basis.scope_id,'demo','shop_order_state',business_key,(extract(epoch from src_time)*1000000)::bigint);
   if rec.expires_at<=statement_timestamp() then return 'outside_window';end if;
 else
 insert into hi.fact(customer_id,channel,scope_id,receipt_id,received_at,event_name,definition_id,source_code,properties,validity)
 values(p_customer,'dtc',basis.scope_id,rec.id,rec.received_at,'order_state',basis.definition_id,'shopify_order_webhook',payload,'eligible');
 end if;
 if amounts is not null then
   insert into hi.shop_order_amount(customer_id,channel,scope_id,receipt_id,digest,evidence)
   values(p_customer,'dtc',basis.scope_id,rec.id,extensions.digest(amounts::text,'sha256'),amounts) on conflict do nothing;
 end if;
 return case when is_new then 'recorded' else 'duplicate' end;
exception when no_data_found or too_many_rows then return 'unavailable';
 when invalid_datetime_format or datetime_field_overflow then return 'invalid';
end $$;

create index if not exists shop_order_receipt_history on hi.receipt(customer_id,channel,scope_id,origin_action_ref,occurred_at desc,received_at desc)
 where environment='demo' and source_kind='shop_order_state' and purpose='order_reporting';
create index if not exists shop_order_customer_lookup on hi.fact(customer_id,channel,scope_id,(properties->>'customerId'),(properties->>'orderId'))
 where source_code='shopify_order_webhook' and event_name='order_state' and validity='eligible';

-- Shared point-in-time source for the store report and the independently authorized person calculation.
create or replace function hi.shop_order_versions(brand bigint,shop text,as_of timestamptz,only_order text)
returns table(scope_id uuid,connection_id uuid,receipt_id uuid,fact_id uuid,order_ref text,occurred_at timestamptz,
 received_at timestamptz,properties jsonb,newest bigint) language sql stable set search_path='' as $$
 with ranked as (
 select b.scope_id,b.connection_id,r.id as receipt_id,f.id as fact_id,r.origin_action_ref,r.occurred_at,r.received_at,f.properties,
  dense_rank() over(partition by r.customer_id,r.channel,r.scope_id,r.origin_action_ref order by r.occurred_at desc) as newest,
  bool_and(r.expires_at>statement_timestamp()) over(partition by r.customer_id,r.channel,r.scope_id,r.origin_action_ref,r.occurred_at) as retained
 from hi.shop_order_reporting_basis b join hi.receipt r on (r.customer_id,r.channel,r.scope_id,r.actor_epoch)=(b.customer_id,b.channel,b.scope_id,b.generation)
 join hi.fact f on (f.customer_id,f.channel,f.scope_id,f.receipt_id,f.received_at,f.definition_id)=
   (r.customer_id,r.channel,r.scope_id,r.id,r.received_at,b.definition_id)
 join hi.capability proof on (proof.customer_id,proof.channel,proof.scope_id,proof.connection_id,proof.capability)=
   (b.customer_id,b.channel,b.scope_id,b.connection_id,'order_reporting_demo') and f.properties->>'capability'=proof.id::text
 where b.customer_id=brand and b.store_ref=shop and (only_order is null or r.origin_action_ref=only_order) and as_of between b.starts_at and statement_timestamp()
   and r.environment='demo' and r.source_kind='shop_order_state' and r.purpose='order_reporting'
   and r.received_at<=as_of and r.occurred_at<=as_of
   and r.occurred_at>=b.starts_at and proof.status='ready' and proof.request_scope @> array['read_orders']
   and proof.observed_at>=b.window_since and r.received_at>=proof.observed_at and r.received_at<proof.valid_until
   and f.properties->>'connection'=b.connection_id::text and f.source_code='shopify_order_webhook' and f.validity='eligible'
   and not hi.shop_order_cut(brand,b.scope_id,r.origin_action_ref)
 )
 select v.scope_id,v.connection_id,v.receipt_id,v.fact_id,v.origin_action_ref,v.occurred_at,v.received_at,v.properties,v.newest
 from ranked v where v.newest=1 and v.retained;
$$;
create or replace function hi.shop_order_versions(brand bigint,shop text,as_of timestamptz)
returns table(scope_id uuid,connection_id uuid,receipt_id uuid,fact_id uuid,order_ref text,occurred_at timestamptz,
 received_at timestamptz,properties jsonb,newest bigint) language sql stable set search_path='' as $$
 select * from hi.shop_order_versions(brand,shop,as_of,null);
$$;
revoke all on function hi.shop_order_versions(bigint,text,timestamptz,text),hi.shop_order_versions(bigint,text,timestamptz) from public,anon,authenticated,service_role;

create or replace function public.hommio_shop_order_report(p_customer bigint,p_shop text,p_as_of timestamptz default null)
returns jsonb language sql stable security definer set search_path='' as $$
 with basis as materialized (
   select * from hi.shop_order_reporting_basis where customer_id=p_customer and store_ref=p_shop
 ), versions as (
   select order_ref as origin_action_ref,properties->>'status' as status,properties->>'cancelled' as cancelled,newest
   from hi.shop_order_versions(p_customer,p_shop,coalesce(p_as_of,statement_timestamp()))
 ), orders as (
   select origin_action_ref,case when count(*)=1 then min(status) else 'conflict' end as state,
     case when count(*)=1 then min(cancelled)::boolean end as cancelled from versions where newest=1 group by origin_action_ref
 ), totals as (
   select state,count(*) as n from orders group by state
 )
 select case when (select count(*) from basis)<>1 or coalesce(p_as_of,statement_timestamp()) not between (select min(starts_at) from basis) and statement_timestamp()
 then jsonb_build_object('coverage','unknown')
 when not exists(select from orders) then jsonb_build_object('coverage','awaiting_observations')
 else jsonb_build_object('coverage','observed','observedOrders',(select count(*) from orders),
   'states',(select jsonb_object_agg(state,n) from totals),'observedCancelled',(select count(*) from orders where cancelled is true))
 end;
$$;
revoke all on hi.shop_order_reporting_basis from public,anon,authenticated,service_role;
revoke all on function public.hommio_observe_shop_order(bigint,text,jsonb),public.hommio_shop_order_report(bigint,text,timestamptz) from public,anon,authenticated;
grant execute on function public.hommio_observe_shop_order(bigint,text,jsonb),public.hommio_shop_order_report(bigint,text,timestamptz) to service_role;
notify pgrst,'reload schema';
commit;
