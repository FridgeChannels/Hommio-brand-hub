-- Isolated candidate. Existing reward attempts, events and points keep their own lifecycle.
begin;
create or replace function public.hommio_demo_recipe_observe(p_sn text,p_recipe uuid,p_view uuid,p_start uuid)
returns jsonb language plpgsql security definer set search_path=''
set lock_timeout='150ms' as $$
declare k bigint; scope uuid; sub hi.subject; service_grant hi.permission; analysis_grant hi.permission;
 at_time timestamptz; prior hi.receipt; opened hi.receipt; event_id uuid:=gen_random_uuid(); receipt_id uuid;
 event_kind text:=case when p_start is null then 'recipe_read_started' else 'recipe_read_5s' end;
begin
 if p_view is null or p_recipe is null then return null;end if;
 select c.customer_id into strict k from public.hommio_card_context(p_sn) c
 join public.hommio_recipe_channel rc on (rc.customer_id,rc.channel,rc.recipe_id)=(c.customer_id,c.channel,p_recipe) and rc.enabled
 join public.hommio_recipe content on content.id=rc.recipe_id and
 ((content.owner='brand' and content.customer_id=c.customer_id) or (content.owner='hommio' and content.customer_id is null))
 where c.channel='dtc';
 perform pg_advisory_xact_lock(hashtextextended('recipe-view:'||p_view::text,0));
 at_time:=clock_timestamp();
 select r.scope_id into strict scope from hi.route r join hi.scope sc using(customer_id,channel,scope_id)
 where (r.customer_id,r.channel,r.sn,r.slot)=(k,'dtc',p_sn,'recipe.read') and sc.state='active' and sc.scope_kind='store'
 and r.starts_at<=at_time and (r.ends_at is null or r.ends_at>at_time);
 select * into strict sub from hi.subject where (customer_id,channel,scope_id,sn,kind)=(k,'dtc',scope,p_sn,'card')
 and started_at<=at_time and revoked_at is null and (expires_at is null or expires_at>at_time);
 select * into strict service_grant from hi.commerce_permission_at(k,scope,sub.id,'service','local-recipe-service-v1',at_time);
 if p_start is not null then
  select r.* into strict opened from hi.receipt r join public.hommio_event e on (e.id,e.customer_id,e.channel,e.sn)=(p_start,k,'dtc',p_sn) and r.origin_action_ref=e.id::text
  where (r.customer_id,r.channel,r.scope_id,r.environment,r.source_kind,r.source_key,r.primary_subject,r.actor_epoch,r.origin_action_ref)=
   (k,'dtc',scope,'demo','recipe_read_started',p_view::text,sub.id,sub.epoch,p_start::text)
   and r.expires_at>at_time and (e.name,e.properties->>'recipe_id')=('recipe_read_started',p_recipe::text);
 end if;
 select * into prior from hi.receipt where (customer_id,channel,scope_id,environment,source_kind,source_key,source_revision)=
 (k,'dtc',scope,'demo',event_kind,p_view::text,1);
 if found then
  if (prior.primary_subject,prior.actor_epoch)=(sub.id,sub.epoch) and prior.expires_at>at_time and exists(select from public.hommio_event e
   where (e.id::text,e.customer_id,e.channel,e.sn,e.name,e.properties->>'recipe_id')=(prior.origin_action_ref,k,'dtc',p_sn,event_kind,p_recipe::text))
  then return jsonb_build_object('eventId',prior.origin_action_ref);end if;
  return null;
 end if;
 if p_start is not null and (at_time<opened.occurred_at+interval '5 seconds' or at_time>opened.occurred_at+interval '15 minutes') then return null;end if;
 insert into public.hommio_event(id,customer_id,channel,sn,name,occurred_at,properties)
 values(event_id,k,'dtc',p_sn,event_kind,at_time,jsonb_strip_nulls(jsonb_build_object('view_id',p_view,'recipe_id',p_recipe,
 'start_event_id',p_start,'environment','demo','source','registered_card')));
 insert into hi.receipt(customer_id,channel,scope_id,source_kind,source_key,source_revision,occurred_at,schema_version,environment,digest,primary_subject,
 actor_epoch,purpose,permission_id,expires_at,producer_kind,origin_action_ref,origin_system)
 values(k,'dtc',scope,event_kind,p_view::text,1,at_time,1,'demo',extensions.digest(jsonb_build_array(p_view,p_recipe,event_kind,p_start,sub.id,sub.epoch)::text,'sha256'),
 sub.id,sub.epoch,'service',service_grant.id,least(service_grant.expires_at,sub.expires_at),'business',event_id::text,'hommio') returning id into receipt_id;
 insert into hi.receipt_use(customer_id,channel,scope_id,receipt_id,source_subject_id,purpose,permission_id,permission_revision,recorded_at)
 values(k,'dtc',scope,receipt_id,sub.id,'service',service_grant.id,service_grant.revision,clock_timestamp());
 select * into analysis_grant from hi.commerce_permission_at(k,scope,sub.id,'analysis','local-recipe-analysis-v1',at_time);
 if analysis_grant.id is not null and (p_start is null or exists(
  select from hi.receipt_use u join lateral hi.continuous_analysis_permission(k,'dtc',scope,sub.id,u.permission_id,opened.occurred_at,'local-recipe-analysis-v1') allow on true
  where (u.customer_id,u.channel,u.scope_id,u.receipt_id,u.source_subject_id,u.purpose)=(k,'dtc',scope,opened.id,sub.id,'analysis')
 )) then
  insert into hi.receipt_use(customer_id,channel,scope_id,receipt_id,source_subject_id,purpose,permission_id,permission_revision,recorded_at)
  values(k,'dtc',scope,receipt_id,sub.id,'analysis',analysis_grant.id,analysis_grant.revision,clock_timestamp());
 end if;
 return jsonb_build_object('eventId',event_id);
exception when no_data_found or too_many_rows or lock_not_available then return null;
end $$;
revoke all on function public.hommio_demo_recipe_observe(text,uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.hommio_demo_recipe_observe(text,uuid,uuid,uuid) to service_role;

create or replace function public.hommio_demo_recipe_report(k bigint,ch text,card_sn text,as_of timestamptz default null)
returns jsonb language sql stable security definer set search_path='' as $$
 with routes as (select r.scope_id,count(*) over() as matches from hi.route r join hi.scope sc using(customer_id,channel,scope_id)
 where (r.customer_id,r.channel,r.sn,r.slot,sc.state,sc.scope_kind)=(k,ch,card_sn,'recipe.read','active','store')
 and r.starts_at<=statement_timestamp() and (r.ends_at is null or r.ends_at>statement_timestamp())), observed as (
 select e.id,e.name,e.properties->>'recipe_id' recipe,e.occurred_at from routes
 join hi.subject s on (s.customer_id,s.channel,s.scope_id,s.sn,s.kind)=(k,ch,routes.scope_id,card_sn,'card')
 join hi.receipt r on (r.customer_id,r.channel,r.scope_id,r.primary_subject,r.actor_epoch,r.environment)=(k,ch,s.scope_id,s.id,s.epoch,'demo')
 join public.hommio_event e on (e.id::text,e.customer_id,e.channel,e.sn,e.name)=(r.origin_action_ref,k,ch,card_sn,r.source_kind)
 join hi.receipt_use u on (u.customer_id,u.channel,u.scope_id,u.receipt_id,u.source_subject_id,u.purpose)=(k,ch,r.scope_id,r.id,s.id,'analysis')
 join lateral hi.continuous_analysis_permission(k,ch,s.scope_id,s.id,u.permission_id,r.occurred_at,'local-recipe-analysis-v1') allow on true
 where routes.matches=1 and s.revoked_at is null and (s.expires_at is null or s.expires_at>statement_timestamp()) and r.expires_at>statement_timestamp()
 and r.source_kind in ('recipe_read_started','recipe_read_5s') and greatest(r.received_at,u.recorded_at)<=coalesce(as_of,statement_timestamp())
 ), counts as (
 select recipe,count(*) filter(where name='recipe_read_started') as starts,count(*) filter(where name='recipe_read_5s') as qualified,
 max(occurred_at) as latest from observed group by recipe order by latest desc,recipe limit 51
 )
 select case when ch='dtc' and exists(select from public.hommio_sn_registered where (customer_id,channel,sn)=(k,ch,card_sn)) then
 jsonb_build_object('subject','card','coverage',case when exists(select from counts) then 'observed' else 'unknown' end,
 'more',(select count(*)>50 from counts),'recipes',coalesce((select jsonb_agg(jsonb_build_object('recipeId',c.recipe,'starts',c.starts,'qualified',c.qualified,'title',p.title)
 order by c.latest desc,c.recipe) from (select * from counts order by latest desc,recipe limit 50)c left join public.hommio_recipe p on p.id=c.recipe::uuid
 and ((p.owner='brand' and p.customer_id=k) or (p.owner='hommio' and p.customer_id is null))),'[]')) end
$$;
revoke all on function public.hommio_demo_recipe_report(bigint,text,text,timestamptz) from public,anon,authenticated;
grant execute on function public.hommio_demo_recipe_report(bigint,text,text,timestamptz) to service_role;
notify pgrst,'reload schema';
commit;
