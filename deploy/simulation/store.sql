\set ON_ERROR_STOP on
begin;
do $$ begin
 if current_database() <> 'hommio_simulation' then raise exception 'Dedicated simulation database required'; end if;
end $$;
create schema if not exists sim;
revoke all on schema sim from public;
create table if not exists sim.visit (
 id uuid primary key default gen_random_uuid(), capability uuid not null unique default gen_random_uuid(),
 run text not null, customer_id bigint not null, sn text not null, device_id text not null check (length(trim(device_id))>0),
 request_id uuid not null unique, simulated_at timestamptz not null, received_at timestamptz not null default clock_timestamp(),
 foreign key(customer_id,sn) references public.hommio_card(customer_id,sn)
);
create index if not exists sim_visit_device on sim.visit(device_id,simulated_at);
create table if not exists sim.action (
 visit_id uuid not null references sim.visit, action_id uuid not null, path text not null, name text not null,
 elapsed_ms bigint not null check(elapsed_ms>=0), received_at timestamptz not null default clock_timestamp(),
 status smallint, receipt_id uuid, source_id uuid, outcome text, attempts int not null default 1,
 last_received_at timestamptz not null default clock_timestamp(), primary key(visit_id,path,action_id)
);
alter table sim.action add column if not exists client_executed_at timestamptz;
alter table sim.action add column if not exists payload_hash text;
alter table sim.action add column if not exists processed_at timestamptz;
create unique index if not exists sim_source_once on sim.action(path,source_id) where source_id=action_id;
create or replace function public.sim_visit_open(p_run text,p_sn text,p_device text,p_at timestamptz,p_request uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v sim.visit;
begin
 insert into sim.visit(run,customer_id,sn,device_id,request_id,simulated_at)
 select p_run,c.customer_id,c.sn,p_device,p_request,p_at from public.hommio_card c where c.sn=p_sn
 on conflict(request_id) do nothing;
 select * into v from sim.visit where request_id=p_request;
 if v.id is null then return null; end if;
 if (v.run,v.sn,v.device_id,v.simulated_at) is distinct from (p_run,p_sn,p_device,p_at) then raise exception 'Conflicting submission' using errcode='22023';end if;
 return jsonb_build_object('visit',v.id,'token',v.capability);
end $$;
create or replace function public.sim_action_start(p_run text,p_sn text,p_token uuid,p_id uuid,p_path text,p_name text,p_ms bigint,p_source uuid)
returns uuid language plpgsql security definer set search_path='' as $$
declare v sim.visit; linked uuid;
begin
 select * into v from sim.visit where run=p_run and sn=p_sn and capability=p_token;
 if v.id is null then return null;end if;
 if p_ms<0 or p_ms>extract(epoch from clock_timestamp()-v.received_at)*1000+5000 then raise exception 'Invalid elapsed time' using errcode='22023';end if;
 insert into sim.action as a(visit_id,action_id,path,name,elapsed_ms,source_id) values(v.id,p_id,p_path,p_name,p_ms,p_source)
 on conflict(visit_id,path,action_id) do update set attempts=a.attempts+1,last_received_at=clock_timestamp()
 where (a.path,a.name,a.source_id) is not distinct from (excluded.path,excluded.name,excluded.source_id)
 returning visit_id into linked;
 if linked is null then raise exception 'Conflicting action' using errcode='22023';end if;
 return linked;
end $$;
create or replace function public.sim_action_finish(p_visit uuid,p_id uuid,p_path text,p_status integer,p_receipt uuid,p_outcome text)
returns void language sql security definer set search_path='' as $$
 update sim.action set processed_at=clock_timestamp(),status=p_status, receipt_id=coalesce(receipt_id,p_receipt), outcome=p_outcome
 where visit_id=p_visit and action_id=p_id and path=p_path and (status is null or status>=400 or p_status<400);
$$;
create or replace function public.sim_action_claim(p_run text,p_sn text,p_token uuid,p_id uuid,p_path text,p_name text,p_ms bigint,p_source uuid,p_hash text,p_executed timestamptz)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v uuid; a sim.action;
begin
 v:=public.sim_action_start(p_run,p_sn,p_token,p_id,p_path,p_name,p_ms,p_source);
 if v is null then return null;end if;
 update sim.action set payload_hash=p_hash,client_executed_at=coalesce(client_executed_at,p_executed)
 where visit_id=v and path=p_path and action_id=p_id and (payload_hash is null or payload_hash=p_hash) returning * into a;
 if not found then raise exception 'Conflicting payload' using errcode='22023';end if;
 return jsonb_build_object('visit',v,'receipt',a.receipt_id,'status',a.status);
exception when unique_violation then raise exception 'Action belongs to another visit' using errcode='22023';
end $$;
revoke all on function public.sim_action_claim(text,text,uuid,uuid,text,text,bigint,uuid,text,timestamptz) from public,anon,authenticated;
grant execute on function public.sim_action_claim(text,text,uuid,uuid,text,text,bigint,uuid,text,timestamptz) to service_role;
create or replace view sim.timeline as
 select v.run,v.sn,v.device_id,v.id visit_id,a.action_id,a.name,a.path,
 v.simulated_at+a.elapsed_ms*interval '1 millisecond' simulated_at,a.received_at,a.last_received_at,
 a.attempts,a.status,a.outcome,a.source_id,a.receipt_id,
 case when e.id is not null then 'hommio_event' when l.operation_id is not null then 'hommio_list_operation'
 when r.id is not null then 'hi.receipt' end verified_source, a.client_executed_at,a.processed_at
 from sim.visit v join sim.action a on a.visit_id=v.id
 left join public.hommio_event e on a.path='events' and e.customer_id=v.customer_id and e.sn=v.sn and e.id=a.source_id
 left join public.hommio_list_operation l on a.path='shopping' and a.source_id=a.action_id and l.customer_id=v.customer_id and l.sn=v.sn and l.operation_id=a.source_id
 left join hi.receipt r on r.customer_id=v.customer_id and r.id=a.receipt_id
 and exists(select from hi.subject s where s.id=r.primary_subject and s.sn=v.sn and s.customer_id=v.customer_id);
revoke all on function public.sim_visit_open(text,text,text,timestamptz,uuid),public.sim_action_start(text,text,uuid,uuid,text,text,bigint,uuid),public.sim_action_finish(uuid,uuid,text,integer,uuid,text) from public,anon,authenticated;
grant execute on function public.sim_visit_open(text,text,text,timestamptz,uuid),public.sim_action_start(text,text,uuid,uuid,text,text,bigint,uuid),public.sim_action_finish(uuid,uuid,text,integer,uuid,text) to service_role;
create index if not exists sim_visit_run_date on sim.visit(run,simulated_at);
create or replace function public.sim_report(p_run text,p_day date,p_offset int)
returns setof sim.timeline language sql stable security definer set search_path='' as $$
 select t.* from sim.timeline t where t.run=p_run and
 (p_day is null or (t.simulated_at at time zone 'America/New_York')::date=p_day)
 order by t.simulated_at desc,t.visit_id,t.path,t.action_id limit 200 offset greatest(p_offset,0)
$$;
revoke all on function public.sim_report(text,date,int) from public,anon,authenticated;
grant execute on function public.sim_report(text,date,int) to service_role;
commit;
