begin;
-- Existing canonical event; scope and permission are resolved without accepting browser properties.
create or replace function hi.open_card_route(k bigint,ch text,card_sn text,at_time timestamptz)
returns table(scope_id uuid,route_id uuid,route_revision bigint,subject_id uuid,epoch bigint,subject_until timestamptz)
language sql stable set search_path='' as $$
 with routes as (
  select r.*, count(*) over() as matches from hi.route r where (r.customer_id,r.channel,r.sn,r.slot)=(k,ch,card_sn,'card.open')
   and r.starts_at<=at_time and (r.ends_at is null or r.ends_at>at_time)
 ), subjects as (
 select r.scope_id,r.id as route_id,r.version::bigint as route_revision,s.id as subject_id,s.epoch::bigint,s.expires_at,count(*) over() as eligible from routes r
 join hi.scope location using(customer_id,channel,scope_id)
 join hi.subject s on (s.customer_id,s.channel,s.scope_id,s.kind,s.sn)=(k,ch,r.scope_id,'card',card_sn)
 where r.matches=1 and location.scope_kind='store' and location.state='active' and location.created_at<=at_time
 and s.started_at<=at_time and s.revoked_at is null and (s.expires_at is null or s.expires_at>statement_timestamp())
 ) select scope_id,route_id,route_revision,subject_id,epoch,expires_at from subjects where eligible=1
$$;
create or replace function hi.open_digest(e public.hommio_event,route_id uuid,route_revision bigint)
returns bytea language sql stable strict set search_path='' as $$
 select extensions.digest(jsonb_build_array(e.customer_id,e.channel,e.sn,e.id,e.name,extract(epoch from e.occurred_at),
  e.properties,route_id,route_revision)::text,'sha256')
$$;

create or replace function hi.capture_registered_open(p_customer bigint,p_sn text,p_event uuid,writer_env text)
returns jsonb language plpgsql security invoker set search_path='' set lock_timeout='350ms' as $$
declare e public.hommio_event; r record; svc hi.permission; analysis hi.permission; rid uuid; captured_at timestamptz; policy_prefix text;
begin
 if writer_env not in ('demo','live') or writer_env is null then raise exception 'unsupported registered writer';end if;
 policy_prefix:=case writer_env when 'demo' then 'local-open-' else 'open-' end;
 -- Preserve the normal event and its existing reward triggers. Returning identifies the winning insert even against legacy writers.
 insert into public.hommio_event(id,customer_id,sn,channel,name,occurred_at,properties)
 select p_event,c.customer_id,c.sn,c.channel,'open_card',clock_timestamp(),jsonb_build_object('source','registered_card')
 from public.hommio_card_context(p_sn) c where (c.customer_id,c.channel)=(p_customer,'dtc')
 on conflict(id) do nothing returning * into e;
 if e.id is null then
  select * into e from public.hommio_event where id=p_event;
  if e.id is null then return '{"outcome":"unavailable"}';end if;
  if (e.customer_id,e.channel,e.sn,e.name) is distinct from (p_customer,'dtc'::text,p_sn,'open_card'::text) then return '{"outcome":"conflict"}';end if;
  return '{"outcome":"duplicate"}';
 end if;
 begin
  select * into strict r from hi.open_card_route(p_customer,e.channel,p_sn,e.occurred_at);
  select * into strict svc from hi.commerce_permission_at(p_customer,r.scope_id,r.subject_id,'service',policy_prefix||'service-v1',e.occurred_at);
  captured_at:=clock_timestamp();
  insert into hi.receipt(customer_id,channel,scope_id,source_kind,source_key,source_revision,occurred_at,received_at,schema_version,
    environment,digest,primary_subject,actor_epoch,purpose,permission_id,expires_at,producer_kind,origin_action_ref,origin_system,business_event)
  values(p_customer,e.channel,r.scope_id,'registered_open',e.id::text,1,e.occurred_at,captured_at,1,
    writer_env,hi.open_digest(e,r.route_id,r.route_revision),r.subject_id,r.epoch,'service',svc.id,
    least(svc.expires_at,r.subject_until),'business',e.id::text,'hommio',case when writer_env='live' then e.id end) returning id into rid;
  insert into hi.receipt_use(customer_id,channel,scope_id,receipt_id,source_subject_id,purpose,permission_id,permission_revision,recorded_at)
  values(p_customer,e.channel,r.scope_id,rid,r.subject_id,'service',svc.id,svc.revision,captured_at);
  select * into analysis from hi.commerce_permission_at(p_customer,r.scope_id,r.subject_id,'analysis',policy_prefix||'analysis-v1',e.occurred_at);
  if analysis.id is not null then
   insert into hi.receipt_use(customer_id,channel,scope_id,receipt_id,source_subject_id,purpose,permission_id,permission_revision,recorded_at)
   values(p_customer,e.channel,r.scope_id,rid,r.subject_id,'analysis',analysis.id,analysis.revision,captured_at);
  end if;
 exception when no_data_found or too_many_rows or integrity_constraint_violation or lock_not_available
  or insufficient_privilege or undefined_table or undefined_function then
  return '{"outcome":"recorded","provenance":"unavailable"}';
 end;
 return jsonb_build_object('outcome','recorded','provenance',writer_env);
end $$;
create or replace function public.hommio_capture_demo_open(p_customer bigint,p_sn text,p_event uuid)
returns jsonb language sql security definer set search_path='' as $$
 select hi.capture_registered_open(p_customer,p_sn,p_event,'demo');
$$;
revoke all on function hi.capture_registered_open(bigint,text,uuid,text),hi.open_card_route(bigint,text,text,timestamptz),hi.open_digest(public.hommio_event,uuid,bigint),
 public.hommio_capture_demo_open(bigint,text,uuid) from public,anon,authenticated,service_role;
grant execute on function public.hommio_capture_demo_open(bigint,text,uuid) to service_role;
notify pgrst,'reload schema';
commit;
