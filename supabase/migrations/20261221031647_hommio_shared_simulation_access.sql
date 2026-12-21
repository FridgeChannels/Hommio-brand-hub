-- Operator access is through SQL. The gateway is the only public RPC caller.
create schema sim_access;
revoke all on schema sim_access from public, anon, authenticated;
create table sim_access.control (
 singleton boolean primary key default true check(singleton),
 enabled boolean not null default false,
 generation uuid not null default gen_random_uuid()
);
insert into sim_access.control default values;
create function sim_access.rotate_access() returns trigger language plpgsql set search_path='' as $$
begin
 if new.enabled is distinct from old.enabled then new.generation:=gen_random_uuid(); end if;
 return new;
end $$;
create trigger rotate before update on sim_access.control for each row execute function sim_access.rotate_access();

create table sim_access.visit (
 id uuid primary key default gen_random_uuid(), token uuid not null unique default gen_random_uuid(),
 request_id uuid not null unique, generation uuid not null, customer_id bigint not null, sn text not null,
 device_id text not null check(length(btrim(device_id))>0 and length(device_id)<=256),
 simulated_at timestamptz not null, received_at timestamptz not null default clock_timestamp()
);
create index sim_visit_card on sim_access.visit(customer_id,sn,simulated_at);
create table sim_access.action (
 visit_id uuid not null references sim_access.visit, id uuid not null, name text not null check(length(name) between 1 and 100),
 attributes jsonb not null check(jsonb_typeof(attributes)='object' and octet_length(attributes::text)<=16384),
 simulated_at timestamptz not null, received_at timestamptz not null default clock_timestamp(),
 client_executed_at timestamptz, primary key(visit_id,id,name)
);
create index sim_action_clock on sim_access.action(simulated_at);

create function public.hommio_sim_enter(p_sn text,p_device text,p_at timestamptz,p_request uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v sim_access.visit; epoch uuid; owner_id bigint;
begin
 select generation into epoch from sim_access.control where enabled for share;
 if epoch is null then return null; end if;
 select customer_id into owner_id from public.hommio_card where sn=p_sn;
 if not found then return null; end if;
 insert into sim_access.visit(request_id,generation,customer_id,sn,device_id,simulated_at)
 values(p_request,epoch,owner_id,p_sn,p_device,p_at) on conflict(request_id) do nothing;
 select * into strict v from sim_access.visit where request_id=p_request;
 if v.generation<>epoch then return null; end if;
 if (v.sn,v.customer_id,v.device_id,v.simulated_at) is distinct from (p_sn,owner_id,p_device,p_at) then
  raise exception 'Visit ID conflict' using errcode='22023';
 end if;
 return jsonb_build_object('visit',v.id,'token',v.token);
end $$;
create function sim_access.active_visit(p_sn text,p_token uuid) returns sim_access.visit
language sql set search_path='' as $$
 select v.* from sim_access.control c join sim_access.visit v using(generation)
 join public.hommio_card k on k.customer_id=v.customer_id and k.sn=v.sn
 where c.enabled and v.sn=p_sn and v.token=p_token for share of c;
$$;
create function public.hommio_sim_allowed(p_sn text,p_token uuid) returns boolean language sql
security definer set search_path='' as $$
 select case when p_token is null then exists(select from sim_access.control,public.hommio_card where enabled and sn=p_sn)
 else (sim_access.active_visit(p_sn,p_token)).id is not null end;
$$;
create function public.hommio_sim_observe(p_sn text,p_token uuid,p_id uuid,p_ms bigint,p_name text,p_data jsonb,p_executed timestamptz default null)
returns timestamptz language plpgsql security definer set search_path='' as $$
declare v sim_access.visit; a sim_access.action; action_time timestamptz;
begin
 v:=sim_access.active_visit(p_sn,p_token);
 if v.id is null then return null; end if;
 if p_ms is null or p_ms<0 or p_ms>extract(epoch from clock_timestamp()-v.received_at)*1000+5000 then
  raise exception 'Invalid elapsed time' using errcode='22023';
 end if;
 action_time:=v.simulated_at+p_ms*interval '1 millisecond';
 insert into sim_access.action(visit_id,id,name,attributes,simulated_at,client_executed_at) values(v.id,p_id,p_name,p_data,action_time,p_executed)
 on conflict do nothing;
 select * into strict a from sim_access.action where visit_id=v.id and id=p_id and name=p_name;
 if a.attributes is distinct from p_data then raise exception 'Action ID conflict' using errcode='22023'; end if;
 return a.simulated_at;
end $$;
revoke all on all tables in schema sim_access from public,anon,authenticated;
revoke all on function public.hommio_sim_enter(text,text,timestamptz,uuid), public.hommio_sim_observe(text,uuid,uuid,bigint,text,jsonb,timestamptz),
 public.hommio_sim_allowed(text,uuid) from public,anon,authenticated;
grant execute on function public.hommio_sim_enter(text,text,timestamptz,uuid), public.hommio_sim_observe(text,uuid,uuid,bigint,text,jsonb,timestamptz),
 public.hommio_sim_allowed(text,uuid) to service_role;

-- A simulated household can share its list across devices without touching the card owner's list.
create table sim_access.shopping (
 customer_id bigint not null, sn text not null, items jsonb not null default '{}', primary key(customer_id,sn)
);
create function public.hommio_sim_shopping(p_sn text,p_token uuid,p_operation uuid,p_ms bigint,p_body jsonb,p_executed timestamptz default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v sim_access.visit; entries jsonb; versions jsonb; delta jsonb; key text; prior jsonb; stamp timestamptz;
begin
 v:=sim_access.active_visit(p_sn,p_token);
 if v.id is null then return null; end if;
 if p_operation is not null then
  if p_body->>'action' is distinct from 'batch' or jsonb_typeof(p_body->'changes') is distinct from 'array'
     or jsonb_array_length(p_body->'changes') not between 1 and 60 or jsonb_typeof(p_body->'expected') is distinct from 'object' then
   raise exception 'Invalid list edit' using errcode='22023';
  end if;
  insert into sim_access.shopping(customer_id,sn) values(v.customer_id,v.sn) on conflict do nothing;
  select items into entries from sim_access.shopping where (customer_id,sn)=(v.customer_id,v.sn) for update;
  select attributes into prior from sim_access.action where visit_id=v.id and id=p_operation and name='shopping.batch';
  if found and prior is distinct from p_body then raise exception 'Conflicting replay' using errcode='22023'; end if;
  if prior is null then
   select coalesce(jsonb_object_agg(k,val->'revision'),'{}') into versions from jsonb_each(entries) as t(k,val);
   if versions is distinct from p_body->'expected' then raise exception 'List changed' using errcode='22023'; end if;
   for delta in select value from jsonb_array_elements(p_body->'changes') loop
    key:=(delta->>'id')::uuid::text;
    if key is null or (delta->>'action'='add' and entries ? key)
     or (delta->>'action' in ('edit','remove') and ((entries->key->'revision') is distinct from (delta->'revision') or not entries ? key)) then
     raise exception 'Conflicting item' using errcode='22023';
    end if;
    if delta->>'action'='remove' then entries:=entries-key;
    elsif delta->>'action' in ('add','edit') and length(trim(delta->>'label')) between 1 and 160 then
     entries:=jsonb_set(entries,array[key],jsonb_build_object('id',key,'label',delta->>'label','kitchen',delta->'kitchen',
      'purchased',coalesce((delta->>'purchased')::boolean,false),'revision',coalesce((entries->key->>'revision')::int,0)+1));
    else raise exception 'Invalid item' using errcode='22023'; end if;
   end loop;
   stamp:=public.hommio_sim_observe(p_sn,p_token,p_operation,p_ms,'shopping.batch',p_body,p_executed);
   update sim_access.shopping set items=entries where (customer_id,sn)=(v.customer_id,v.sn);
  end if;
 else select items into entries from sim_access.shopping where (customer_id,sn)=(v.customer_id,v.sn);
 end if;
 return jsonb_build_object('items',coalesce((select jsonb_agg(t.val order by t.k) from jsonb_each(entries) as t(k,val)),'[]'),'kitchenVersion',1);
end $$;
revoke all on sim_access.shopping from public,anon,authenticated;
revoke all on function public.hommio_sim_shopping(text,uuid,uuid,bigint,jsonb,timestamptz) from public,anon,authenticated;
grant execute on function public.hommio_sim_shopping(text,uuid,uuid,bigint,jsonb,timestamptz) to service_role;
-- The registered-card storefront model contains published merchandise. No wallet, identity or list is returned.
create function public.hommio_sim_catalog(p_sn text,p_token uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare v sim_access.visit; home jsonb;
begin
 v:=sim_access.active_visit(p_sn,p_token);
 if v.id is null then return null; end if;
 home:=public.hommio_home(p_sn);
 if home is null then return null; end if;
 return jsonb_build_object('sn',p_sn,'brand',home->'brand','channel',home->'channel','banners',coalesce(home->'banners','[]'),
  'products',coalesce(home->'products','[]'),'appearance',null,'storefront',null,'outboundPolicy',1);
end $$;
revoke all on function public.hommio_sim_catalog(text,uuid) from public,anon,authenticated;
grant execute on function public.hommio_sim_catalog(text,uuid) to service_role;

create view sim_access.timeline as
 select v.customer_id,v.sn,v.device_id,v.id visit_id,v.simulated_at visit_start,v.received_at visit_received_at,
 a.id action_id,a.name,a.simulated_at,a.client_executed_at,a.received_at,a.attributes
 from sim_access.visit v left join sim_access.action a on a.visit_id=v.id;
revoke all on sim_access.timeline from public,anon,authenticated;
