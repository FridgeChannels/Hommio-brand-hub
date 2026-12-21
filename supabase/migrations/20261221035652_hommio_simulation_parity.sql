-- Guest content is read through the normal registered card endpoint. Only synthetic household state lives here.
create table sim_access.household (
 customer_id bigint not null, sn text not null, saved jsonb not null default '{}',
 surveys jsonb not null default '{}', tickets jsonb not null default '{}',
 points integer not null default 0 check (points>=0), primary key(customer_id,sn)
);
revoke all on sim_access.household from public,anon,authenticated,service_role;

create function sim_access.read_state(p_sn text,p_token uuid) returns jsonb
language plpgsql set search_path='' as $$
declare v sim_access.visit; h sim_access.household;
begin
 v:=sim_access.active_visit(p_sn,p_token);
 if v.id is null then return null; end if;
 select * into h from sim_access.household where customer_id=v.customer_id and sn=v.sn;
 return jsonb_build_object('saved',coalesce(h.saved,'{}'),'surveys',coalesce(h.surveys,'{}'),
   'tickets',coalesce(h.tickets,'{}'),'points',coalesce(h.points,0));
end $$;

-- Validate the original browser envelope before substituting the server's visit.
-- The P0-A field predicate is checked against observations.sql by the regression suite.
create function sim_access.validate_observation(event_name text,props jsonb) returns void
language plpgsql immutable set search_path='' as $$
begin
 if event_name is null
 or event_name not in ('coupon_list_open','coupon_visible','product_rail_scroll','surface_open','banner_click','banner_visible','product_detail','variant_select','survey_start','survey_exit','coupon_copy','coupon_open',
 'recipe_read_start','recipe_read_qualified','survey_submitted','coupon_claim_acknowledged','bookmark_save','bookmark_remove','recipe_servings','community_post_open','list_edit','quikr_input','quikr_reply','product_impression','recommendation_click','purchase_cta_click','cart_add','cart_quantity_change','cart_remove','checkout_started')
 or jsonb_typeof(props) is distinct from 'object' or props-array['surface','ref','visit','variant','placement','quantity','turn','branch','intent','campaign','operation','handler','intentDetail','browser','cartSession','recipe','servings']<>'{}'
 or coalesce(props->>'surface','') not in ('home','shopping','quikr','community','coupons','store','recipe','survey','cart','product')
 or coalesce(props->>'visit','') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
 or (props ? 'browser' and coalesce(props->>'browser','') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$')
 or (props ? 'cartSession' and (event_name not in ('cart_add','cart_quantity_change','cart_remove','checkout_started') or coalesce(props->>'cartSession','') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'))
 or (event_name in ('coupon_list_open','coupon_visible') and props->>'surface' is distinct from 'coupons')
 or (event_name='coupon_visible' and not props ? 'ref')
 or (event_name='product_rail_scroll' and (props->>'surface' is distinct from 'home' or props->>'placement' is distinct from 'product_list'))
 or (props ?| array['recipe','servings'] and (event_name<>'list_edit' or coalesce(props->>'recipe','') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' or coalesce(props->>'servings','') !~ '^[1-9][0-9]{0,4}$'))
 or (props ? 'turn' and coalesce(props->>'turn','') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$')
 or (props ? 'campaign' and coalesce(props->>'campaign','') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$')
 or (props ? 'ref' and coalesce(props->>'ref','') !~* '^([0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}|[0-9]{1,20})$')
 or (props ? 'variant' and coalesce(props->>'variant','') !~ '^[0-9]{1,20}$')
 or (props ? 'quantity' and coalesce(props->>'quantity','') !~ '^[0-9]{1,7}$')
 or (props ? 'operation' and (event_name<>'list_edit' or coalesce(props->>'operation','') not in ('add','edit','remove','batch')))
 or (props ? 'handler' and (event_name not in ('quikr_input','quikr_reply') or coalesce(props->>'handler','') not in ('product_context','hommio_guide')))
 or (props ? 'intentDetail' and (event_name not in ('quikr_input','quikr_reply') or coalesce(props->>'intentDetail','') not in ('back','home','shopping','purchased','recipes','community','saved','history','earn','points','wallet','offers','connect','account','tasks','surveys','campaigns','website','products','savedProducts','preferences','directory','task','recipe','item','post','survey','campaign','product','coupon','comment','platform','search','choice','expiring','ingredients','listAdd','listCheck','listRemove','saveProduct','savePost','productOffers','productReviews','productRecipes','productAlternatives','subscription','tracking','support','capabilities','guide','clarify','none','fallback','coupons','ambiguous')))
 or (props ? 'intent' and coalesce(props->>'intent','') not in ('products','coupons','subscription','tracking','support','ambiguous'))
 or (props ? 'branch' and coalesce(props->>'branch','') not in ('language_gate','language_notice','intent_pending','client_shortcut','client_clarify','server_search','server_answer','catalog','empty_catalog','offer_destination','destination_unavailable','clarify','cancelled','request_failed','timed_out','open_coupons','explicit_button'))
 or (props ? 'placement' and coalesce(props->>'placement','') not in ('banner','product_list'))
 then raise invalid_parameter_value;end if;
end $$;

create function sim_access.record_action(p_sn text,p_token uuid,p_id uuid,p_ms bigint,p_name text,p_data jsonb,p_executed timestamptz)
returns jsonb language plpgsql set search_path='' as $$
declare v sim_access.visit; instant timestamptz;
begin
 v:=sim_access.active_visit(p_sn,p_token);
 if v.id is null then return null;end if;
 if p_name like 'observation.%' then
  perform sim_access.validate_observation(substr(p_name,13),p_data);
  p_data:=p_data||jsonb_build_object('visit',v.id,'browser',v.device_id);
 elsif p_name not like 'events.%' and p_name<>'operation.recipe_attempt' then
  raise invalid_parameter_value;
 end if;
 instant:=public.hommio_sim_observe(p_sn,p_token,p_id,p_ms,p_name,p_data,p_executed);
 if instant is null then return null;end if;
 return jsonb_build_object('eventId',p_id,'recorded',true,'enabled',true,'simulated_at',instant);
end $$;

-- One row lock per household. Commit the mutation and its original receipt together.
create function sim_access.apply_action(p_sn text,p_token uuid,p_id uuid,p_ms bigint,p_name text,p_data jsonb,p_executed timestamptz)
returns jsonb language plpgsql set search_path='' as $$
declare v sim_access.visit; h sim_access.household; prior sim_access.action; object_id text; cost integer;
begin
 v:=sim_access.active_visit(p_sn,p_token);
 if v.id is null then return null;end if;
 insert into sim_access.household(customer_id,sn) values(v.customer_id,v.sn) on conflict do nothing;
 select * into strict h from sim_access.household where customer_id=v.customer_id and sn=v.sn for update;
 select * into prior from sim_access.action where visit_id=v.id and id=p_id and name=p_name;
 if found then
  if prior.attributes is distinct from p_data then raise exception 'Operation conflict' using errcode='22023';end if;
  return prior.attributes;
 end if;
 if p_name='community.save' then
  object_id:=(p_data->>'postId')::uuid::text;
  if (p_data->>'saved')::boolean then h.saved:=h.saved||jsonb_build_object(object_id,true);
  else h.saved:=h.saved-object_id; end if;
 elsif p_name='recipe.read' then
  if not exists(select from sim_access.action where visit_id=v.id and id=p_id
     and name='operation.recipe_attempt' and attributes->>'recipe_id'=p_data->>'recipeId'
     and clock_timestamp()>=received_at+interval '5 seconds') then
    raise invalid_parameter_value;
  end if;
 elsif p_name='survey.submit' then
  object_id:=(p_data->>'surveyId')::uuid::text;
  if h.surveys ? object_id or not exists(select from public.hommio_survey where customer_id=v.customer_id and id=object_id::uuid
    and points=(p_data->>'points')::integer) or not coalesce(public.hommio_valid_survey_answers(object_id::uuid,p_data->'answers'),false) then
    raise exception 'Invalid or repeated submission' using errcode='22023';
  end if;
  h.surveys:=h.surveys||jsonb_build_object(object_id,p_id);
  h.points:=h.points+(p_data->>'points')::integer;
 elsif p_name='coupon.claim' then
  object_id:=(p_data->>'id')::uuid::text;
  cost:=(p_data->>'threshold')::integer;
  if h.tickets ? object_id or cost<0 or h.points<cost then raise exception 'Offer unavailable' using errcode='22023';end if;
  h.tickets:=h.tickets||jsonb_build_object(object_id,p_data);
  h.points:=h.points-cost;
 else raise invalid_parameter_value;
 end if;
 perform public.hommio_sim_observe(p_sn,p_token,p_id,p_ms,p_name,p_data,p_executed);
 update sim_access.household set saved=h.saved,points=h.points,tickets=h.tickets,surveys=h.surveys
 where customer_id=v.customer_id and sn=v.sn;
 return p_data;
end $$;

-- One canonical row for a logical event, preferring the observation envelope if the legacy event shares its ID.
-- Operations such as shopping.batch are receipts, not a second consumer event.
create view sim_access.consumer_event with (security_invoker=true) as
with streams as (
 select 'simulation'::text as mode,v.customer_id,v.sn,v.device_id,v.id as visit_id,a.id,
   split_part(a.name,'.',2) as name,a.simulated_at as occurred_at,a.received_at,a.attributes as properties,
   (a.name like 'observation.%') as observed
 from sim_access.visit v join sim_access.action a on v.id=a.visit_id
 where a.name like 'events.%' or a.name like 'observation.%'
 union all
 select 'live',e.customer_id,e.sn,null::text,null::uuid,e.id,e.name,e.occurred_at,null::timestamptz,e.properties,false
 from public.hommio_event e where e.sn is not null
 union all
 select 'live',a.customer_id,s.sn,a.properties->>'browser',(a.properties->>'visit')::uuid,
   a.action_id,a.event_name,a.occurred_at,a.received_at,a.properties,true
 from hi.p0a_readable_action a join hi.subject s on (s.customer_id,s.id)=(a.customer_id,a.primary_subject)
 where a.environment='live'
)
select distinct on (mode,customer_id,sn,id,name) mode,customer_id,sn,device_id,visit_id,id,name,occurred_at,received_at,properties
from streams order by mode,customer_id,sn,id,name,observed desc,received_at nulls last;
revoke all on sim_access.consumer_event from public,anon,authenticated,service_role;
revoke all on all functions in schema sim_access from public,anon,authenticated,service_role;

create or replace function public.hommio_sim_gateway(operation text, args jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare supplied text:=current_setting('request.headers',true)::jsonb->>'x-hommio-simulation-key';
 sn text:=args->>'p_sn'; token uuid:=(args->>'p_token')::uuid;
begin
 if supplied is null or not exists(select from sim_access.gateway_access where key_digest=sha256(convert_to(supplied,'UTF8'))) then
  raise insufficient_privilege using message='Simulation gateway required';
 end if;
 case operation
 when 'state' then return sim_access.read_state(sn,token);
 when 'event' then return sim_access.record_action(sn,token,(args->>'p_id')::uuid,(args->>'p_ms')::bigint,
  args->>'p_name',args->'p_data',(args->>'p_executed')::timestamptz);
 when 'apply' then return sim_access.apply_action(sn,token,(args->>'p_id')::uuid,(args->>'p_ms')::bigint,
  args->>'p_name',args->'p_data',(args->>'p_executed')::timestamptz);
 when 'hommio_sim_allowed' then return to_jsonb(public.hommio_sim_allowed(sn,token));
 when 'hommio_sim_enter' then return public.hommio_sim_enter(sn,args->>'p_device',(args->>'p_at')::timestamptz,(args->>'p_request')::uuid);
 when 'hommio_sim_catalog' then return public.hommio_sim_catalog(sn,token);
 when 'hommio_sim_observe' then return to_jsonb(public.hommio_sim_observe(sn,token,(args->>'p_id')::uuid,(args->>'p_ms')::bigint,
  args->>'p_name',args->'p_data',(args->>'p_executed')::timestamptz));
 when 'hommio_sim_shopping' then return public.hommio_sim_shopping(sn,token,(args->>'p_operation')::uuid,(args->>'p_ms')::bigint,args->'p_body',(args->>'p_executed')::timestamptz);
 else raise invalid_parameter_value using message='Unknown simulation operation';
 end case;
end $$;
revoke all on function public.hommio_sim_gateway(text,jsonb) from public,authenticated;
grant execute on function public.hommio_sim_gateway(text,jsonb) to anon;
