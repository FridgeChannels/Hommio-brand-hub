-- Candidate, isolated DTC. Existing current-state table and legacy RPC retain their contracts.
begin;
create table hi.community_save_operation (
 customer_id bigint not null,channel text not null,scope_id uuid not null,sn text not null,subject_id uuid not null,
 operation_id uuid not null,post_id uuid not null,saved boolean not null,changed boolean not null,
 occurred_at timestamptz not null,expires_at timestamptz not null,subject_epoch bigint not null,
 primary key(customer_id,channel,sn,operation_id),
 foreign key(customer_id,channel,scope_id,subject_id,sn) references hi.subject(customer_id,channel,scope_id,id,sn),
 check(expires_at>occurred_at)
);
create index community_save_history on hi.community_save_operation(customer_id,channel,scope_id,subject_id,post_id,occurred_at desc) where changed;
alter table hi.community_save_operation enable row level security;
alter table hi.community_save_operation force row level security;
revoke all on hi.community_save_operation from public,anon,authenticated,service_role;

create function public.hommio_demo_community_save(p_sn text,p_post uuid,p_saved boolean,p_operation uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare k bigint; scope uuid; sub hi.subject; svc hi.permission; analysis hi.permission; old hi.community_save_operation;
 at_time timestamptz;until_at timestamptz; flipped boolean; legacy boolean; fact_name text; rid uuid; prior_timeout text;
begin
 if p_operation is null or p_saved is null then return null;end if;
 select c.customer_id into k from public.hommio_card_context(p_sn) c join public.hommio_visible_community_post p
 on (p.customer_id,p.channel,p.id)=(c.customer_id,c.channel,p_post) where c.channel='dtc';
 if not found then return null;end if;
 -- Serialize replay of one key and transitions on a single card/post, without locking other posts.
 perform pg_advisory_xact_lock(hashtextextended('community-op:'||p_operation::text,0));
 perform pg_advisory_xact_lock(hashtextextended(concat_ws(':','community-post',k,p_sn,p_post),0));
 at_time:=clock_timestamp();
 select * into old from hi.community_save_operation where (customer_id,channel,sn,operation_id)=(k,'dtc',p_sn,p_operation);
 if found then
  if old.post_id<>p_post or old.saved<>p_saved then return '{"conflict":true}';end if;
  return jsonb_build_object('saved',exists(select from public.hommio_community_save where (customer_id,sn,post_id)=(k,p_sn,p_post)),
   'changed',false,'replayed',true);
 end if;
 if exists(select from public.hommio_event where id=p_operation) then return '{"conflict":true}';end if;
 begin
  select r.scope_id into strict scope from hi.route r join hi.scope sc using(customer_id,channel,scope_id)
   where (r.customer_id,r.channel,r.sn,r.slot)=(k,'dtc',p_sn,'community.save') and sc.state='active' and sc.scope_kind='store'
   and r.starts_at<=at_time and (r.ends_at is null or r.ends_at>at_time);
  select * into strict sub from hi.subject where (customer_id,channel,scope_id,sn,kind)=(k,'dtc',scope,p_sn,'card')
   and started_at<=at_time and revoked_at is null and (expires_at is null or expires_at>at_time);
  select * into strict svc from hi.commerce_permission_at(k,scope,sub.id,'service','local-community-service-v1',at_time);
 exception when no_data_found or too_many_rows then
  legacy:=public.hommio_set_community_save(p_sn,p_post,p_saved);
  if legacy is null then return null;end if;
  return jsonb_build_object('saved',legacy);
 end;
 if p_saved then
  insert into public.hommio_community_save(customer_id,sn,post_id) values(k,p_sn,p_post) on conflict do nothing;
 else
  delete from public.hommio_community_save where (customer_id,sn,post_id)=(k,p_sn,p_post);
 end if;
 flipped:=found;until_at:=least(sub.expires_at,svc.expires_at);
 insert into hi.community_save_operation(customer_id,channel,scope_id,sn,subject_id,operation_id,post_id,saved,changed,occurred_at,expires_at,subject_epoch)
 values(k,'dtc',scope,p_sn,sub.id,p_operation,p_post,p_saved,flipped,at_time,until_at,sub.epoch);
 if flipped then
  fact_name:=case when p_saved then 'community_saved' else 'community_unsaved' end;
  insert into public.hommio_event(id,customer_id,channel,sn,name,occurred_at,properties)
   values(p_operation,k,'dtc',p_sn,fact_name,at_time,jsonb_build_object('post_id',p_post,'saved',p_saved,'environment','demo','source','registered_card'));
  prior_timeout:=current_setting('lock_timeout');
  begin
   perform set_config('lock_timeout',least(150,coalesce(nullif(setting::integer,0),150))::text,true) from pg_settings where name='lock_timeout';
   insert into hi.receipt(customer_id,channel,scope_id,source_kind,source_key,source_revision,occurred_at,schema_version,environment,digest,primary_subject,
    actor_epoch,purpose,permission_id,expires_at,producer_kind,origin_action_ref,origin_system)
   values(k,'dtc',scope,'community_save',p_operation::text,1,at_time,1,'demo',extensions.digest(jsonb_build_array(p_operation,p_post,p_saved,sub.id,sub.epoch)::text,'sha256'),
    sub.id,sub.epoch,'service',svc.id,until_at,'business',p_operation::text,'hommio') returning id into rid;
   insert into hi.receipt_use(customer_id,channel,scope_id,receipt_id,source_subject_id,purpose,permission_id,permission_revision,recorded_at)
   values(k,'dtc',scope,rid,sub.id,'service',svc.id,svc.revision,clock_timestamp());
   select * into analysis from hi.commerce_permission_at(k,scope,sub.id,'analysis','local-community-analysis-v1',at_time);
   if analysis.id is not null then
    insert into hi.receipt_use(customer_id,channel,scope_id,receipt_id,source_subject_id,purpose,permission_id,permission_revision,recorded_at)
    values(k,'dtc',scope,rid,sub.id,'analysis',analysis.id,analysis.revision,clock_timestamp());
   end if;
   perform set_config('lock_timeout',prior_timeout,true);
  exception when lock_not_available or integrity_constraint_violation or insufficient_privilege or undefined_table or undefined_function then
   raise warning 'Community save analysis receipt unavailable';
  end;
 end if;
 return jsonb_build_object('saved',p_saved,'changed',flipped,'eventId',case when flipped then p_operation end);
end $$;
revoke all on function public.hommio_demo_community_save(text,uuid,boolean,uuid) from public,anon,authenticated,service_role;
grant execute on function public.hommio_demo_community_save(text,uuid,boolean,uuid) to service_role;
notify pgrst,'reload schema';
commit;
