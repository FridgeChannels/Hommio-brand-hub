begin;
-- Evaluate the entire current order before attributing a status to any person.
create or replace function hi.person_order_evidence(brand bigint,shop text,person uuid,at_time timestamptz)
returns table(order_ref text,state text,cancelled boolean,receipt_id uuid,fact_id uuid,identity_id uuid,permission_id uuid,brand_use_id uuid)
language sql stable set search_path='' as $$
 with store_basis as materialized (select * from hi.shop_order_reporting_basis where customer_id=brand and store_ref=shop),
 authority as materialized (
   select b.*,use_cap.id as brand_use_id,p.id as permission_id,p.effective_at,p.available_at,p.history_from,p.history_until,
    p.revision as permission_revision,use_cap.revision as brand_revision,use_cap.observed_at as brand_use_since
   from store_basis b join hi.subject s on (s.customer_id,s.channel,s.scope_id,s.kind,s.id)=
    (b.customer_id,b.channel,b.scope_id,'person',person)
   cross join lateral (
    select a.* from hi.capability a where (a.customer_id,a.channel,a.scope_id,a.connection_id,a.capability)=
    (brand,'dtc',b.scope_id,b.connection_id,'order_profile_demo') and a.observed_at<=statement_timestamp() order by a.observed_at desc limit 1
   ) use_cap
   cross join lateral (
    select grant_row.* from hi.permission grant_row where (grant_row.customer_id,grant_row.channel,grant_row.scope_id,grant_row.subject_id,grant_row.purpose)=
    (brand,'dtc',b.scope_id,person,'order_profile') and grant_row.available_at<=statement_timestamp() and grant_row.effective_at<=statement_timestamp()
    order by grant_row.revision desc limit 1
   ) p
   where (select count(*) from store_basis)=1 and s.revoked_at is null and s.started_at<=at_time
    and (s.expires_at is null or s.expires_at>statement_timestamp()) and use_cap.status='ready' and use_cap.observed_at<=at_time
    and use_cap.valid_until>statement_timestamp() and use_cap.request_scope @> array['read_orders']
    and p.policy_version='demo-order-profile-v1' and p.state='allow' and p.revoked_at is null and p.expires_at>statement_timestamp()
    and greatest(p.available_at,p.effective_at)<=at_time and at_time between b.starts_at and statement_timestamp()
    and not exists(select from hi.tombstone t where (t.customer_id,t.channel,t.scope_id,t.purpose)=(brand,'dtc',b.scope_id,'order_profile')
      and t.target_digest=extensions.digest(person::text,'sha256') and t.cut_at<=statement_timestamp())
 ), candidate_orders as materialized (
   select distinct f.properties->>'orderId' as order_ref
   from authority p join hi.external_identity i on
    (i.customer_id,i.channel,i.scope_id,i.connection_id,i.person_id,i.provider,i.account_ref,i.id_namespace)=
    (brand,'dtc',p.scope_id,p.connection_id,person,'shopify',p.account_ref,'customer')
   join hi.fact f on (f.customer_id,f.channel,f.scope_id)=(brand,'dtc',p.scope_id)
    and f.properties->>'customerId'=substr(i.remote_ref_locator,length('gid://shopify/Customer/')+1)
   where i.remote_ref_locator ~ '^gid://shopify/Customer/[1-9][0-9]{0,19}$' and i.revoked_at is null
    and greatest(i.available_at,i.verified_at,i.valid_from)<=at_time and (i.valid_to is null or i.valid_to>statement_timestamp())
    and f.source_code='shopify_order_webhook' and f.event_name='order_state' and f.validity='eligible' and f.received_at<=at_time
 ), latest as (
   select v.*,count(*) over(partition by v.scope_id,v.order_ref) as observations
   from candidate_orders c cross join lateral hi.shop_order_versions(brand,shop,at_time,c.order_ref) v where v.newest=1
 )
 select v.order_ref,v.properties->>'status',(v.properties->>'cancelled')::boolean,v.receipt_id,v.fact_id,m.id,p.permission_id,p.brand_use_id
 from latest v join authority p on (p.scope_id,p.connection_id)=(v.scope_id,v.connection_id)
 cross join lateral (
   select i.*,count(*) over() as matches from hi.external_identity i
   where (i.customer_id,i.channel,i.scope_id,i.connection_id,i.provider,i.account_ref,i.id_namespace)=
    (brand,'dtc',p.scope_id,p.connection_id,'shopify',p.account_ref,'customer')
    and i.remote_ref_locator='gid://shopify/Customer/'||(v.properties->>'customerId')
    and greatest(i.available_at,i.verified_at)<=at_time and i.valid_from<=v.occurred_at
    and (i.valid_to is null or i.valid_to>v.occurred_at)
    -- A previous owner's overlapping claim remains an ambiguity even after unbinding.
 ) m
 where v.observations=1 and m.matches=1 and m.person_id=person and m.revoked_at is null
   and (m.valid_to is null or m.valid_to>statement_timestamp())
   and not exists(select from hi.external_identity other
     where (other.customer_id,other.channel,other.scope_id,other.connection_id,other.provider,other.account_ref,other.id_namespace,other.remote_ref_locator)=
       (brand,'dtc',p.scope_id,p.connection_id,'shopify',p.account_ref,'customer',m.remote_ref_locator)
       and other.id<>m.id and other.revoked_at is null and greatest(other.available_at,other.verified_at,other.valid_from)<=statement_timestamp()
       and (other.valid_to is null or other.valid_to>statement_timestamp()))
   and (v.occurred_at>=greatest(p.available_at,p.effective_at,p.brand_use_since)
    or (p.permission_revision=1 and p.brand_revision=1 and v.occurred_at>=p.history_from and v.occurred_at<p.history_until))
   and not exists(select from hi.tombstone t where (t.customer_id,t.channel,t.scope_id,t.purpose)=(brand,'dtc',p.scope_id,'order_profile')
     and t.cut_at<=statement_timestamp() and t.target_digest in (extensions.digest('shopify/order/'||v.order_ref,'sha256'),
        extensions.digest(m.id::text,'sha256'),extensions.digest(p.permission_id::text,'sha256')));
$$;
create or replace function public.hommio_person_order_report(p_customer bigint,p_shop text,p_person uuid,p_as_of timestamptz default null)
returns jsonb language sql stable security definer set search_path='' as $$
 with evidence as materialized (
   select * from hi.person_order_evidence(p_customer,p_shop,p_person,coalesce(p_as_of,statement_timestamp()))
 ), totals as (select state,count(*) as n from evidence group by state)
 select case when count(*)=0 then jsonb_build_object('coverage','unknown','subjectKind','person')
 else jsonb_build_object('coverage','observed','subjectKind','person','observedOrders',count(*),
  'states',(select jsonb_object_agg(state,n) from totals),'observedCancelled',count(*) filter(where cancelled)) end from evidence;
$$;
revoke all on function hi.person_order_evidence(bigint,text,uuid,timestamptz),public.hommio_person_order_report(bigint,text,uuid,timestamptz)
 from public,anon,authenticated,service_role;
grant execute on function public.hommio_person_order_report(bigint,text,uuid,timestamptz) to service_role;
notify pgrst,'reload schema';
commit;
