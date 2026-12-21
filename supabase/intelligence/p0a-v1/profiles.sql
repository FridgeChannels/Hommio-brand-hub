-- Source-specific readers are installed independently of first-party observations.
-- Keep the verified source and environment filters on each branch.
create or replace function hi.p0a_source_profile_events(k bigint,sc uuid,shop text,unit text,sub uuid,env text,pilot boolean)
returns table(id uuid,t timestamptz,name text,source text,object_ref text,basis text,details jsonb)
language plpgsql stable set search_path='' as $$
begin
 if unit='card' and pilot and to_regclass('hi.usable_commerce_fact') is not null then
  return query select f.action_id,f.source_at,f.event_name,f.placement,f.properties->>'product_id','verified_card_event'::text,
   jsonb_strip_nulls(jsonb_build_object('placement',f.placement,'quantity',f.properties->'quantity'))
  from hi.usable_commerce_fact f where (f.customer_id,f.channel,f.scope_id,f.card_subject)=(k,'dtc',sc,sub);
 end if;
 if unit='person' and to_regprocedure('hi.person_order_evidence(bigint,text,uuid,timestamptz)') is not null then
  return query select e.fact_id,r.occurred_at,'order_'||e.state,'shopify'::text,e.order_ref,'verified_person_order'::text,'{}'::jsonb
  from hi.person_order_evidence(k,shop,sub,statement_timestamp()) e join hi.receipt r
   on (r.customer_id,r.channel,r.scope_id,r.id,r.environment)=(k,'dtc',sc,e.receipt_id,env);
 end if;
end $$;
revoke all on function hi.p0a_source_profile_events(bigint,uuid,text,text,uuid,text,boolean) from public,anon,authenticated,service_role;

create or replace function public.hommio_p0a_stores(k bigint,env text) returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('id',scope_id,'name',store_ref) order by store_ref,scope_id),'[]') from hi.scope
 where customer_id=k and channel='dtc' and scope_kind='store' and state='active' and
 (hi.p0a_store_on(k,scope_id,env) or (env='demo' and k=9017 and store_ref='hommio-p0a-demo.myshopify.com'))
$$;
create or replace function public.hommio_first_profile(k bigint,sc uuid,unit text,ref text,env text,cursor_key jsonb)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare shop text; subj hi.subject; out_json jsonb; panel jsonb:='{}'; pilot boolean; product jsonb; after_time timestamptz; after_id uuid;
begin
 if not exists(select from jsonb_array_elements(public.hommio_p0a_stores(k,env)) e where e->>'id'=sc::text) then return null;end if;
 select store_ref into strict shop from hi.scope where (customer_id,channel,scope_id)=(k,'dtc',sc);
 pilot:=env='demo' and k=9017 and shop='hommio-p0a-demo.myshopify.com';
 if unit='product' then
 product:=public.hommio_product_profile(k,shop,ref::uuid);
 if product is null then return null;end if;
 return jsonb_build_object('kind',unit,'reference',ref,'shop',shop,'product',product,'environment',env);end if;
 if unit not in ('card','person') then return null;end if;
 select * into strict subj from hi.subject where (customer_id,channel,scope_id,kind)=(k,'dtc',sc,unit)
 and case when unit='card' then sn=ref else id::text=ref end
 and started_at<=statement_timestamp() and revoked_at is null and (expires_at is null or expires_at>statement_timestamp());
 if unit='card' and not exists(select from public.hommio_card_context(ref) x where (x.customer_id,x.channel)=(k,'dtc')) then return null;end if;
 if cursor_key is not null then
 after_time:=(cursor_key->>'time')::timestamptz;after_id:=(cursor_key->>'id')::uuid;
 if after_time is null or after_id is null then raise invalid_parameter_value;end if;
 end if;
 if pilot and unit='card' then
 panel:=jsonb_build_object('shoppingList',public.hommio_list_evidence(k,'dtc',subj.id,null));
 -- Other legacy card readers select their own route. Never attach another store's result.
 if (select count(*)=1 and bool_and(r.scope_id=sc) from hi.route r where (r.customer_id,r.channel,r.sn,r.slot)=(k,'dtc',ref,'quikr.turn')
 and r.starts_at<=statement_timestamp() and (r.ends_at is null or r.ends_at>statement_timestamp())) then
 panel:=panel||jsonb_build_object('conversations',public.hommio_quikr_sessions_by_sn(k,'dtc',ref)->'sessions');end if;
 end if;
 if env='live' and unit='card' then
  with recent as (
   select distinct on (r.session_id) r.id,r.session_id,r.occurred_at,sess.expires_at
   from hi.receipt r join hi.subject sess on (sess.customer_id,sess.channel,sess.scope_id,sess.id,sess.epoch,sess.kind)=(k,'dtc',sc,r.session_id,subj.epoch,'session')
   where (r.customer_id,r.channel,r.scope_id,r.primary_subject,r.actor_epoch,r.environment,r.source_kind)=(k,'dtc',sc,subj.id,subj.epoch,'live','quikr_pilot_original')
    and sess.revoked_at is null and r.expires_at>statement_timestamp() and r.occurred_at<=statement_timestamp()
    and exists(select from hi.route rt where (rt.customer_id,rt.channel,rt.scope_id,rt.sn,rt.slot)=(k,'dtc',sc,ref,'quikr.turn')
     and rt.starts_at<=sess.started_at and (rt.ends_at is null or rt.ends_at>statement_timestamp()))
   order by r.session_id,r.occurred_at desc,r.received_at desc,r.id desc
  ), permitted as (
   select r.* from recent r join hi.receipt_use u on (u.customer_id,u.channel,u.scope_id,u.receipt_id,u.source_subject_id,u.purpose)=(k,'dtc',sc,r.id,subj.id,'analysis')
   where exists(select from hi.continuous_source_permission(k,'dtc',sc,subj.id,'analysis',u.permission_id,r.occurred_at,'p0a-quikr-analysis-v1'))
    and not exists(select from hi.tombstone t where (t.customer_id,t.channel,t.scope_id,t.purpose)=(k,'dtc',sc,'analysis')
     and t.cut_at<=statement_timestamp() and t.target_digest in (extensions.digest(r.id::text,'sha256'),extensions.digest(r.session_id::text,'sha256')))
   order by r.occurred_at desc,r.id limit 50
  )
  select panel||jsonb_build_object('conversations',coalesce(jsonb_agg(jsonb_build_object('lastTurn',r.occurred_at,
    'need',case when i.state='resolved' then i.payload->>'intent' end,'interpretationId',i.id,
    'needState',case when r.expires_at<=statement_timestamp() then 'ended' else coalesce(i.state,'unknown') end)
    order by r.occurred_at desc,r.id),'[]'::jsonb)) into panel
   from permitted r left join lateral (
    select i.* from hi.interpretation i join hi.definition d on (d.customer_id,d.channel,d.scope_id,d.id,d.rule_hash)=(k,'dtc',sc,i.definition_id,i.processor_spec_digest)
    where (i.customer_id,i.channel,i.scope_id,i.subject_id,i.subject_epoch,i.receipt_id,i.purpose)=(k,'dtc',sc,subj.id,subj.epoch,r.id,'analysis')
     and (d.domain,d.namespace,d.code,d.subject_kind)=('interpretation','quikr','explicit_need','session') and d.retired_at is null
     and i.payload->>'sessionRef'=r.session_id::text and i.available_at<=statement_timestamp() and least(i.valid_until,r.expires_at)>statement_timestamp()
    order by i.revision desc limit 1
   ) i on true;
 end if;
 with events as materialized (
 select action_id id,occurred_at t,event_name name,properties->>'surface' source,properties->>'ref' object_ref,'client_observation' basis,properties details from hi.p0a_readable_action a
 where unit='card' and (a.customer_id,a.channel,a.scope_id,a.primary_subject,a.environment)=(k,'dtc',sc,subj.id,env)
 union all
 select * from hi.p0a_source_profile_events(k,sc,shop,unit,subj.id,env,pilot)
 union all
 select a.action_id,a.occurred_at,a.event_name,a.properties->>'surface',a.properties->>'ref','attributed_card_event',a.properties
 from hi.receipt_attribution attr
 join hi.receipt r on (r.customer_id,r.channel,r.scope_id,r.id,r.environment)=(k,'dtc',sc,attr.receipt_id,env)
 join hi.p0a_readable_action a on (a.customer_id,a.channel,a.scope_id,a.action_id::text,a.primary_subject,a.environment)=(k,'dtc',sc,r.origin_action_ref,attr.source_subject_id,env)
 join hi.binding b on (b.customer_id,b.channel,b.scope_id,b.id,b.person_id)=(k,'dtc',sc,attr.binding_id,subj.id)
 join hi.connection con on (con.customer_id,con.channel,con.scope_id,con.id)=(k,'dtc',sc,b.connection_id)
 join hi.receipt proof on (proof.customer_id,proof.channel,proof.scope_id,proof.id,proof.environment)=(k,'dtc',sc,attr.proof_receipt_id,env)
 cross join lateral hi.commerce_permission_at(k,sc,subj.id,'analysis','p0a-person-analysis-v1',r.occurred_at) initial
 where unit='person' and (attr.customer_id,attr.channel,attr.scope_id,attr.person_id)=(k,'dtc',sc,subj.id)
 and r.source_kind='onsite_action' and r.primary_subject=attr.source_subject_id and attr.available_at<=statement_timestamp()
 and attr.state='accepted' and attr.ended_at is null and b.revoked_at is null and con.revoked_at is null
 and con.valid_from<=statement_timestamp() and (con.expires_at is null or con.expires_at>statement_timestamp())
 and proof.id<>r.id and proof.expires_at>statement_timestamp() and b.available_at<=attr.available_at and b.verified_at<=attr.available_at and b.expires_at>attr.available_at
 and not exists(select from hi.receipt_attribution n where (n.customer_id,n.channel,n.scope_id,n.receipt_id)=(k,'dtc',sc,r.id) and n.revision>attr.revision and n.available_at<=statement_timestamp())
 and not exists(select from hi.tombstone t where (t.customer_id,t.channel,t.scope_id)=(k,'dtc',sc) and t.cut_at<=statement_timestamp()
 and t.target_digest in (extensions.digest(proof.id::text,'sha256'),extensions.digest(attr.id::text,'sha256'),extensions.digest(b.id::text,'sha256')))
 and exists(select from hi.continuous_source_permission(k,'dtc',sc,subj.id,'analysis',initial.id,r.occurred_at,'p0a-person-analysis-v1'))

 ), distinct_events as materialized (
 select distinct on (id) * from events order by id,(basis='client_observation') asc
 ), recent as (select name,count(*) n,max(t) latest from distinct_events where t>statement_timestamp()-interval '720 hours' group by name),
 page as (select * from distinct_events where after_time is null or (t,id)<(after_time,after_id) order by t desc,id desc limit 51),
 shown as (select * from page order by t desc,id desc limit 50)
 select jsonb_build_object('kind',unit,'reference',ref,'shop',shop,'environment',env,'since',subj.started_at,'asOf',statement_timestamp(),'windowDays',30,
 'timeline',coalesce((select jsonb_agg(jsonb_build_object('id',id,'time',t,'name',name,'source',source,'ref',object_ref,'basis',basis,'details',details) order by t desc,id desc) from shown),'[]'),
 'features',coalesce((select jsonb_agg(jsonb_build_object('name',name,'count',n,'latest',latest) order by name) from recent),'[]'),
 'next',case when (select count(*) from page)>50 then (select jsonb_build_object('time',t,'id',id) from shown order by t,id limit 1) end) into out_json;
 return out_json||panel;
exception when no_data_found or too_many_rows then return null;
end $$;
revoke all on function public.hommio_first_profile(bigint,uuid,text,text,text,jsonb),public.hommio_p0a_stores(bigint,text) from public,anon,authenticated;
grant execute on function public.hommio_first_profile(bigint,uuid,text,text,text,jsonb),public.hommio_p0a_stores(bigint,text) to service_role;
