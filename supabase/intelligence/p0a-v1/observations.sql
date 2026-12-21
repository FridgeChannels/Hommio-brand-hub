-- Additive release, after the hi foundation, receipt-use, source-permission and profile read contracts.
-- No automatic enrollment, demo fixtures or changes to existing business tables.
create or replace function hi.p0a_store_on(k bigint,sc uuid,env text) returns boolean
language sql stable set search_path='' as $$
 select coalesce((select c.mode in ('observe','live') and (c.end_at is null or c.end_at>statement_timestamp()) and c.limits->>'environment'=env
 from hi.control c join hi.scope s using(customer_id,channel,scope_id)
 where (c.customer_id,c.channel,c.scope_id,c.placement,c.feature,s.scope_kind,s.state)=(k,'dtc',sc,'registered_card','p0a','store','active')
 and c.effective_at<=statement_timestamp() order by c.revision desc limit 1),false)
$$;

create or replace function public.hommio_p0a_observe(k bigint,card_sn text,sc uuid,env text,action uuid,event_name text,stamp timestamptz,props jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare c hi.subject; p hi.permission; def uuid; r hi.receipt; fingerprint bytea; reported_stamp timestamptz:=stamp; at_time timestamptz:=statement_timestamp(); result jsonb:='{"enabled":false}';
begin
 if env not in ('demo','live') or env is null or not exists(select from public.hommio_card_context(card_sn) x where (x.customer_id,x.channel)=(k,'dtc')) then return result;end if;
 -- A nearby phone clock may lead the server. Keep the submitted instant in the replay key.
 if stamp>at_time+interval '5 seconds' then raise invalid_parameter_value; end if;
 if stamp>at_time then stamp:=at_time; end if;
 begin
 select s.* into strict c from hi.subject s join hi.route rt on (rt.customer_id,rt.channel,rt.scope_id,rt.sn,rt.slot)=(k,'dtc',s.scope_id,card_sn,'p0a.collect')
 where (s.customer_id,s.channel,s.sn,s.kind)=(k,'dtc',card_sn,'card') and (sc is null or sc=s.scope_id)
 and hi.p0a_store_on(k,s.scope_id,env) and greatest(rt.starts_at,s.started_at)<=coalesce(stamp,at_time)
 and (rt.ends_at is null or rt.ends_at>at_time) and s.revoked_at is null and (s.expires_at is null or s.expires_at>at_time);
 exception when no_data_found or too_many_rows then return result; end;
 select * into p from hi.commerce_permission_at(k,c.scope_id,c.id,'analysis','p0a-actions-analysis-v1',coalesce(stamp,at_time));
 if p.id is null or not exists(select from hi.continuous_source_permission(k,'dtc',c.scope_id,c.id,'analysis',p.id,coalesce(stamp,at_time),'p0a-actions-analysis-v1')) then return result;end if;
 if not coalesce((select mode in ('observe','live') and limits->>'environment'=env and (end_at is null or end_at>coalesce(stamp,at_time))
 from hi.control where (customer_id,channel,scope_id,placement,feature)=(k,'dtc',c.scope_id,'registered_card','p0a')
 and effective_at<=coalesce(stamp,at_time) order by revision desc limit 1),false) then return result;end if;
 if action is null and event_name is null then return jsonb_build_object('enabled',true,'browserScope',c.id::text||'.'||c.epoch::text);end if;
 if event_name is null or action is null or stamp is null or stamp<at_time-interval '10 minutes' or stamp>at_time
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
 select id into strict def from hi.definition where (customer_id,channel,scope_id,domain,namespace,code,version)=(k,'dtc',c.scope_id,'event','p0a','consumer_action',1)
 and valid_from<=stamp and (retired_at is null or retired_at>at_time);
 fingerprint:=extensions.digest(jsonb_build_array(c.id,c.epoch,event_name,extract(epoch from reported_stamp),props)::text,'sha256');
 insert into hi.receipt(customer_id,channel,scope_id,source_kind,source_key,source_revision,occurred_at,received_at,schema_version,environment,digest,primary_subject,
 actor_epoch,purpose,permission_id,expires_at,producer_kind,origin_action_ref,origin_system)
 values(k,'dtc',c.scope_id,'onsite_action',action::text,1,stamp,at_time,1,env,fingerprint,c.id,c.epoch,'analysis',p.id,
 least(p.expires_at,c.expires_at),'consumer',action::text,'hommio')
 on conflict(customer_id,channel,scope_id,environment,source_kind,source_key,source_revision) do nothing returning * into r;
 if r.id is null then
 select * into strict r from hi.receipt where (customer_id,channel,scope_id,environment,source_kind,source_key,source_revision)=(k,'dtc',c.scope_id,env,'onsite_action',action::text,1);
 if r.digest<>fingerprint then return '{"conflict":true}';end if;
 else
 insert into hi.receipt_use(customer_id,channel,scope_id,receipt_id,source_subject_id,purpose,permission_id,permission_revision,recorded_at)
 values(k,'dtc',c.scope_id,r.id,c.id,'analysis',p.id,p.revision,at_time);
 insert into hi.fact(customer_id,channel,scope_id,receipt_id,received_at,event_name,definition_id,action_id,turn_id,source_code,properties,validity)
 values(k,'dtc',c.scope_id,r.id,r.received_at,event_name,def,action,(props->>'turn')::uuid,'consumer_observation',props,'eligible');
 end if;
 return jsonb_build_object('enabled',true,'eventId',action,'receiptId',r.id);
end $$;

create or replace view hi.p0a_readable_action with (security_invoker=true) as
 select r.customer_id,r.channel,r.scope_id,r.primary_subject,r.environment,r.occurred_at,r.received_at,f.action_id,f.event_name,f.properties
 from hi.receipt r join hi.subject c on (c.customer_id,c.channel,c.scope_id,c.id,c.epoch,c.kind)=(r.customer_id,r.channel,r.scope_id,r.primary_subject,r.actor_epoch,'card')
 join hi.receipt_use u on (u.customer_id,u.channel,u.scope_id,u.receipt_id,u.source_subject_id,u.purpose,u.permission_id)=(r.customer_id,r.channel,r.scope_id,r.id,c.id,'analysis',r.permission_id)
 join hi.fact f on (f.customer_id,f.channel,f.scope_id,f.receipt_id,f.received_at)=(r.customer_id,r.channel,r.scope_id,r.id,r.received_at)
 where r.source_kind='onsite_action' and f.source_code='consumer_observation' and r.expires_at>statement_timestamp() and c.revoked_at is null
 and (c.expires_at is null or c.expires_at>statement_timestamp()) and hi.p0a_store_on(r.customer_id,r.scope_id,r.environment)
 and exists(select from hi.continuous_source_permission(r.customer_id,r.channel,r.scope_id,c.id,'analysis',u.permission_id,r.occurred_at,'p0a-actions-analysis-v1'))
 and not exists(select from hi.tombstone t where (t.customer_id,t.channel,t.scope_id,t.purpose)=(r.customer_id,r.channel,r.scope_id,'analysis')
 and t.cut_at<=statement_timestamp() and t.target_digest in (extensions.digest(r.id::text,'sha256'),extensions.digest(f.action_id::text,'sha256')));
revoke all on hi.p0a_readable_action from public,anon,authenticated,service_role;
revoke all on function hi.p0a_store_on(bigint,uuid,text),public.hommio_p0a_observe(bigint,text,uuid,text,uuid,text,timestamptz,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.hommio_p0a_observe(bigint,text,uuid,text,uuid,text,timestamptz,jsonb) to service_role;
