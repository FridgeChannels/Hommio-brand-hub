begin;
create or replace function hi.open_period_et(p_at timestamptz) returns text language sql immutable strict parallel safe set search_path='' as $$
 select case when h between 5 and 11 then 'Morning' when h between 12 and 16 then 'Afternoon'
  when h between 17 and 21 then 'Evening' else 'Night' end from (select extract(hour from p_at at time zone 'America/New_York') as h) local_clock
$$;
revoke all on function hi.open_period_et(timestamptz) from public,anon,authenticated,service_role;
create or replace function public.hommio_open_source_report(p_customer bigint,p_channel text,p_sn text default null)
returns jsonb language sql stable security definer set search_path='' as $$
 with limits as (
  select statement_timestamp() as stop_at,
  (((statement_timestamp() at time zone 'America/New_York')::date-29)::timestamp at time zone 'America/New_York') as start_at
 ), candidates as materialized (
  select c.sn,c.created_at from public.hommio_sn_registered c where (c.customer_id,c.channel)=(p_customer,p_channel)
  and p_channel='dtc' and (p_sn is null or p_sn=c.sn)
 ), allowed as materialized (
  select c.*,mode.environment,mode.policy_prefix,r.scope_id,r.subject_id,r.epoch,p.id as permission_id,p.revision,greatest(p.effective_at,svc.effective_at) as effective_at,greatest(p.available_at,svc.available_at) as available_at
  from candidates c cross join lateral hi.open_card_route(p_customer,p_channel,c.sn,statement_timestamp()) r
  cross join (values ('demo','local-open-'),('live','open-')) mode(environment,policy_prefix)
  cross join lateral hi.commerce_permission_at(p_customer,r.scope_id,r.subject_id,'analysis',mode.policy_prefix||'analysis-v1',statement_timestamp()) p
  cross join lateral hi.commerce_permission_at(p_customer,r.scope_id,r.subject_id,'service',mode.policy_prefix||'service-v1',statement_timestamp()) svc
 ), events as (
  select c.sn,e.id,e.occurred_at,
   case when proof.id is not null then 'verified_'||c.environment
        when receipt.id is not null then 'excluded'
        when e.properties->>'sample'='true' or e.properties->>'demo'='true' or
         coalesce(e.properties->>'environment','') in ('demo','sample','test','preview') then 'excluded'
        else 'unknown' end as classification
  from allowed c cross join limits l join public.hommio_event e
   on (e.customer_id,e.channel,e.sn,e.name)=(p_customer,p_channel,c.sn,'open_card')
   and e.occurred_at between greatest(l.start_at,c.created_at,c.effective_at,c.available_at) and l.stop_at
  join lateral hi.open_card_route(p_customer,p_channel,c.sn,e.occurred_at) rt on (rt.scope_id,rt.subject_id,rt.epoch)=(c.scope_id,c.subject_id,c.epoch)
  left join hi.receipt receipt on (receipt.customer_id,receipt.channel,receipt.scope_id,receipt.source_kind,receipt.source_key,receipt.source_revision)=
   (p_customer,p_channel,c.scope_id,'registered_open',e.id::text,1) and receipt.environment in ('live','demo')
  left join lateral (
   select u.id from hi.receipt_use u join hi.receipt_use svc on
    (svc.customer_id,svc.channel,svc.scope_id,svc.receipt_id,svc.source_subject_id,svc.purpose,svc.permission_id)=
    (p_customer,p_channel,c.scope_id,receipt.id,c.subject_id,'service',receipt.permission_id)
   join lateral hi.commerce_permission_at(p_customer,c.scope_id,c.subject_id,'service',c.policy_prefix||'service-v1',e.occurred_at) sp
    on (sp.id,sp.revision)=(svc.permission_id,svc.permission_revision)
   where (u.customer_id,u.channel,u.scope_id,u.receipt_id,u.source_subject_id,u.purpose,u.permission_id,u.permission_revision)=
    (p_customer,p_channel,c.scope_id,receipt.id,c.subject_id,'analysis',c.permission_id,c.revision)
   and (receipt.origin_system,receipt.producer_kind,receipt.primary_subject,receipt.actor_epoch,receipt.occurred_at,receipt.origin_action_ref)=
    ('hommio','business',c.subject_id,c.epoch,e.occurred_at,e.id::text)
   and receipt.environment=c.environment and (c.environment='demo' or receipt.business_event=e.id)
   and receipt.digest=hi.open_digest(e,rt.route_id,rt.route_revision) and receipt.expires_at>l.stop_at
  ) proof on true
  where not exists(select from hi.tombstone t where (t.customer_id,t.channel,t.scope_id)=(p_customer,p_channel,c.scope_id)
   and t.purpose in ('analysis','service') and t.cut_at<=l.stop_at and t.target_digest in (extensions.digest(e.id::text,'sha256'),extensions.digest(receipt.id::text,'sha256')))
 ), grouped as (
  select count(*) filter(where classification='verified_demo') as demo,count(*) filter(where classification='verified_live') as live,count(distinct sn) filter(where classification='verified_demo') as cards,
   count(*) filter(where classification='unknown') as unresolved
  from events
 ), period_counts as (
  select hi.open_period_et(occurred_at) as period,count(*) as opens,count(distinct sn) as cards
  from events where classification='verified_demo' group by 1
 ), buckets as (
  select jsonb_object_agg(period,coalesce(opens,0)) as opens,jsonb_object_agg(period,coalesce(cards,0)) as cards
  from unnest(array['Morning','Afternoon','Evening','Night']) period left join period_counts using(period)
 ), coverage as (select count(*) filter(where environment='demo') as n,count(*) filter(where environment='live') as live_cards from allowed)
 select case when p_sn is not null and not exists(select from candidates) then null
 else jsonb_build_object('unit','shared_card','eligibleDemoCards',n,'verifiedDemoOpens',case when n>0 then demo end,
  'openedDemoCards',case when n>0 then grouped.cards end,'demoCardOpenRate',grouped.cards::numeric/nullif(n,0),
  'unknownSourceOpens',case when n+live_cards>0 then unresolved end,'eligibleLiveCards',live_cards,
  'liveOpens',case when live_cards>0 and live>0 then live end,'liveCoverage',case when live_cards>0 and live>0 then 'observed' else 'unverified' end,
  'periods',case when n>0 then buckets.opens end,'periodCards',case when n>0 then buckets.cards end,
  'from',start_at,'through',stop_at) end from grouped cross join coverage cross join limits cross join buckets
$$;
revoke all on function public.hommio_open_source_report(bigint,text,text) from public,anon,authenticated,service_role;
grant execute on function public.hommio_open_source_report(bigint,text,text) to service_role;
notify pgrst,'reload schema';
commit;
