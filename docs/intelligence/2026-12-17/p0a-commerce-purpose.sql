-- Local scheduled processor. Consumer requests continue writing the original business event.
begin;
create or replace function hi.commerce_permission_at(k bigint,sc uuid,sub uuid,use_name text,policy text,action_at timestamptz)
returns setof hi.permission language sql stable set search_path='' as $$
  with revisions as materialized (
    select p.* from hi.permission p where (p.customer_id,p.channel,p.scope_id,p.subject_id,p.purpose)=(k,'dtc',sc,sub,use_name)
      and greatest(p.available_at,p.effective_at)<=statement_timestamp()
  ), original as (
    select p.* from revisions p where greatest(p.available_at,p.effective_at)<=action_at order by p.revision desc limit 1
  )
  select p.* from original p where hi.policy_grants_source(p.policy_version,p.source_bases,policy) and p.state='allow'
    and action_at<=clock_timestamp() and p.expires_at>greatest(action_at,statement_timestamp())
    and (p.history_from is null or p.history_from<=action_at) and (p.history_until is null or action_at<p.history_until)
    and (p.revoked_at is null or p.revoked_at>statement_timestamp())
    and (p.revision=(select max(revision) from revisions) or exists(select from
      hi.continuous_source_permission(k,'dtc',sc,sub,use_name,p.id,action_at,policy)))
    and not exists(select from hi.tombstone t where (t.customer_id,t.channel,t.scope_id,t.purpose)=(k,'dtc',sc,use_name)
      and t.target_digest=extensions.digest(sub::text,'sha256') and t.cut_at<=statement_timestamp());
$$;

create or replace view hi.commerce_event_authority as
select e.customer_id,e.channel,sc.scope_id,e.id as event_id,e.sn,e.name,e.occurred_at,e.properties,
 c.id as card_subject,c.epoch,c.expires_at as subject_until,d.id as definition_id,
 service.id as service_permission,service.revision as service_revision,service.expires_at as service_until,
 analysis.id as analysis_permission,analysis.revision as analysis_revision
from public.hommio_event e
join hi.route r on (r.customer_id,r.channel,r.sn,r.slot)=(e.customer_id,e.channel,e.sn,'commerce.catalog')
 and r.id::text=e.properties#>>'{store,route_id}' and r.version::text=e.properties#>>'{store,route_version}'
 and r.starts_at<=e.occurred_at and (r.ends_at is null or r.ends_at>e.occurred_at)
join hi.scope sc on (sc.customer_id,sc.channel,sc.scope_id)=(r.customer_id,r.channel,r.scope_id)
join hi.subject c on (c.customer_id,c.channel,c.scope_id,c.sn,c.kind)=(r.customer_id,r.channel,r.scope_id,r.sn,'card')
 and c.started_at<=e.occurred_at and c.revoked_at is null and (c.expires_at is null or c.expires_at>statement_timestamp())
join hi.definition d on (d.customer_id,d.channel,d.scope_id,d.domain,d.namespace,d.code,d.version)=
 (r.customer_id,r.channel,r.scope_id,'event','commerce',e.name,1)
 and d.valid_from<=e.occurred_at and (d.retired_at is null or d.retired_at>e.occurred_at)
join lateral hi.commerce_permission_at(c.customer_id,c.scope_id,c.id,'service',d.schema_spec->>'servicePolicy',e.occurred_at) service on 'service'=any(d.allowed_uses)
left join lateral hi.commerce_permission_at(c.customer_id,c.scope_id,c.id,'analysis',d.schema_spec->>'analysisPolicy',e.occurred_at) analysis on 'analysis'=any(d.allowed_uses) and not exists(select from hi.tombstone t
 where (t.customer_id,t.channel,t.scope_id,t.purpose)=(r.customer_id,r.channel,r.scope_id,'analysis')
 and t.target_digest=extensions.digest(e.id::text,'sha256') and t.cut_at<=statement_timestamp())
where e.channel='dtc' and e.properties->>'source'='registered_card' and e.properties#>>'{store,basis}'='card_route'
 and sc.scope_kind='store' and sc.state='active' and sc.provider='shopify' and sc.store_ref=e.properties#>>'{store,store_ref}'
 and sc.scope_id::text=e.properties#>>'{store,store_scope_id}' and sc.epoch::text=e.properties#>>'{store,scope_epoch}'
 and e.occurred_at<=statement_timestamp() and c.epoch=1 and d.schema_spec->>'environment'='demo'
 and not exists(select from hi.tombstone t where (t.customer_id,t.channel,t.scope_id)=(r.customer_id,r.channel,r.scope_id)
    and t.purpose='service' and t.target_digest=extensions.digest(e.id::text,'sha256') and t.cut_at<=statement_timestamp());

-- Take the last revision actually available then, including withdrawals. Current SKU/option rows cannot prove a past match.
create or replace function hi.commerce_object_at(k bigint,sc uuid,product_ref text,external_ref text,object_kind text,parent uuid,as_of timestamptz)
returns table(object_id uuid,revision bigint,fields jsonb) language sql stable set search_path='' as $$
  with possible as (
    select o.id,r.revision,r.published_fields,r.withdrawn_at,count(*) over() as matches
    from hi.object o cross join lateral (
      select v.revision,v.published_fields,v.withdrawn_at from hi.object_revision v
      where (v.customer_id,v.channel,v.scope_id,v.object_id)=(k,'dtc',sc,o.id) and v.available_at<=as_of
      order by v.available_at desc,v.revision desc limit 1
    ) r where (o.customer_id,o.channel,o.scope_id,o.kind,o.origin_ref)=(k,'dtc',sc,object_kind,'shopify/'||external_ref)
      and o.product_id::text=product_ref and o.parent_id is not distinct from parent
      and (o.product_detached_at is null or o.product_detached_at>as_of)
  )
  select id,revision,published_fields from possible where matches=1 and withdrawn_at is null
    and published_fields->>'externalId'=external_ref and coalesce(published_fields->>'status','active') not in ('draft','archived','unlisted');
$$;

create or replace function hi.process_commerce_card(k bigint,sc uuid,card_sn text,batch_size integer default 100)
returns jsonb language plpgsql set search_path='' as $$
declare
 row_data record; receipt hi.receipt; at_time timestamptz; prod record; variant jsonb; evidence jsonb; missing_visibility boolean;
 receipts integer:=0; facts integer:=0; processed integer:=0;
begin
 if batch_size is null or batch_size not between 1 and 500 then raise exception 'Invalid commerce batch size'; end if;
 if not pg_try_advisory_xact_lock(hashtextextended(concat_ws('/',k,sc,card_sn,'commerce'),7051)) then return '{"state":"busy"}'; end if;
 for row_data in
   select a.* from hi.commerce_event_authority a
   left join hi.receipt old on (old.customer_id,old.channel,old.scope_id,old.environment,old.source_kind,old.source_key,old.source_revision)=
      (a.customer_id,a.channel,a.scope_id,'demo','card_commerce',a.event_id::text,1)
   where (a.customer_id,a.scope_id,a.sn)=(k,sc,card_sn)
    and (old.id is null or (old.primary_subject=a.card_subject and old.actor_epoch=a.epoch and old.expires_at>statement_timestamp()
      and old.permission_id=a.service_permission and old.digest=extensions.digest(jsonb_build_array(a.event_id,a.name,a.properties)::text,'sha256')
      and a.analysis_permission is not null and not exists(select from hi.fact f where
       (f.customer_id,f.channel,f.scope_id,f.receipt_id,f.received_at)=(k,'dtc',sc,old.id,old.received_at))))
    and not exists(select from hi.tombstone t where (t.customer_id,t.channel,t.scope_id)=(k,'dtc',sc) and t.purpose in ('analysis','service')
        and t.target_digest=extensions.digest(old.id::text,'sha256') and t.cut_at<=statement_timestamp())
   order by a.occurred_at,a.event_id limit batch_size
 loop
   at_time:=clock_timestamp();
   select * into receipt from hi.receipt r where (r.customer_id,r.channel,r.scope_id,r.environment,r.source_kind,r.source_key,r.source_revision)=
     (k,'dtc',sc,'demo','card_commerce',row_data.event_id::text,1) for update;
   if not found then
     insert into hi.receipt(customer_id,channel,scope_id,source_kind,source_key,source_revision,occurred_at,received_at,schema_version,
       environment,digest,primary_subject,actor_epoch,purpose,permission_id,expires_at,producer_kind,origin_action_ref,origin_system)
     values(k,'dtc',sc,'card_commerce',row_data.event_id::text,1,row_data.occurred_at,at_time,1,'demo',
       extensions.digest(jsonb_build_array(row_data.event_id,row_data.name,row_data.properties)::text,'sha256'),row_data.card_subject,row_data.epoch,
       'service',row_data.service_permission,least(row_data.subject_until,row_data.service_until),'business',row_data.event_id::text,'hommio') returning * into receipt;
     insert into hi.receipt_use(customer_id,channel,scope_id,receipt_id,source_subject_id,purpose,permission_id,permission_revision,recorded_at)
     values(k,'dtc',sc,receipt.id,row_data.card_subject,'service',row_data.service_permission,row_data.service_revision,at_time);
     receipts:=receipts+1;
   end if;
   if row_data.analysis_permission is not null and not exists(select from hi.tombstone t where
      (t.customer_id,t.channel,t.scope_id,t.purpose)=(k,'dtc',sc,'analysis') and t.target_digest=extensions.digest(row_data.event_id::text,'sha256') and t.cut_at<=at_time) then
     insert into hi.receipt_use(customer_id,channel,scope_id,receipt_id,source_subject_id,purpose,permission_id,permission_revision,recorded_at)
     values(k,'dtc',sc,receipt.id,row_data.card_subject,'analysis',row_data.analysis_permission,row_data.analysis_revision,at_time) on conflict do nothing;
     select * into prod from hi.commerce_object_at(k,sc,row_data.properties->>'product_id',row_data.properties->>'external_product_id','product',null,row_data.occurred_at);
     select jsonb_object_agg(field.key,field.value) into evidence from jsonb_each(row_data.properties) field
       where field.key=any(array['store','product_id','external_product_id','variant_id','placement','position','content_version',
         'campaign_id','view_id','visible_ms','visible_percent','cart_id','quantity_before','quantity_after','sequence']);
     -- The legacy compatibility endpoint also accepts a bare product ID; only the measured branch adds the visibility proof.
     missing_visibility:=row_data.name='product_impression' and not coalesce(
       evidence->>'placement' in ('banner','product_list') and evidence->>'view_id' ~ '^[0-9a-fA-F-]{36}$'
       and length(evidence->>'content_version')>0 and evidence @> '{"visible_ms":1000,"visible_percent":50}',false);
     if evidence ? 'variant_id' then
       select jsonb_build_object('state','matched','observedId',evidence->>'variant_id','object',v.object_id,'revision',v.revision,'sku',v.fields->>'sku')
       into variant from hi.commerce_object_at(k,sc,evidence->>'product_id','gid://shopify/ProductVariant/'||(evidence->>'variant_id'),'variant',prod.object_id,row_data.occurred_at) v
       where prod.object_id is not null;
       evidence:=evidence||jsonb_build_object('variant',coalesce(variant,jsonb_build_object('state','unknown','observedId',evidence->>'variant_id')));
     end if;
     insert into hi.fact(customer_id,channel,scope_id,receipt_id,received_at,event_name,definition_id,action_id,object_scope_id,object_id,
        object_revision,placement,position,source_code,properties,validity,reason)
     values(k,'dtc',sc,receipt.id,receipt.received_at,row_data.name,row_data.definition_id,row_data.event_id,
       case when prod.object_id is not null then sc end,prod.object_id,prod.revision,evidence->>'placement',case when evidence->>'position' ~ '^[0-9]{1,9}$' then (evidence->>'position')::integer end,
       'registered_card',evidence,case when missing_visibility then 'unknown' else 'eligible' end,
       case when missing_visibility then 'visibility_unverified' end);
     facts:=facts+1;
   end if;
   processed:=processed+1;
 end loop;
 return jsonb_build_object('processed',processed,'receipts',receipts,'facts',facts);
end $$;

-- Read contract for future feature and segment workers. Recheck current authority on every use.
create or replace view hi.usable_commerce_fact as
select f.*,a.card_subject,a.occurred_at as source_at
from hi.commerce_event_authority a join hi.receipt r on
 (r.customer_id,r.channel,r.scope_id,r.environment,r.source_kind,r.source_key,r.source_revision)=
 (a.customer_id,a.channel,a.scope_id,'demo','card_commerce',a.event_id::text,1)
join hi.receipt_use u on (u.customer_id,u.channel,u.scope_id,u.receipt_id,u.source_subject_id,u.purpose,u.permission_id)=
 (a.customer_id,a.channel,a.scope_id,r.id,a.card_subject,'analysis',a.analysis_permission)
join hi.fact f on (f.customer_id,f.channel,f.scope_id,f.receipt_id,f.received_at,f.action_id)=(r.customer_id,r.channel,r.scope_id,r.id,r.received_at,a.event_id)
where f.validity='eligible' and f.definition_id=a.definition_id and f.event_name=a.name
and r.primary_subject=a.card_subject and r.actor_epoch=a.epoch and r.permission_id=a.service_permission and r.expires_at>statement_timestamp()
and r.digest=extensions.digest(jsonb_build_array(a.event_id,a.name,a.properties)::text,'sha256')
and not exists(select from hi.tombstone t where (t.customer_id,t.channel,t.scope_id)=(r.customer_id,r.channel,r.scope_id)
 and t.purpose in ('analysis','service') and t.cut_at<=statement_timestamp() and t.target_digest in
 (extensions.digest(r.id::text,'sha256'),extensions.digest(a.event_id::text,'sha256')));
revoke all on hi.commerce_event_authority,hi.usable_commerce_fact from public,anon,authenticated,service_role;
revoke all on function hi.commerce_permission_at(bigint,uuid,uuid,text,text,timestamptz),
 hi.commerce_object_at(bigint,uuid,text,text,text,uuid,timestamptz),hi.process_commerce_card(bigint,uuid,text,integer) from public,anon,authenticated,service_role;
commit;
