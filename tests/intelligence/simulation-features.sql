-- Local QA only. Run inside a rollback transaction with the simulation migrations loaded.
do $$
declare
 sn0 constant text := 'VOL-O156-B02-02AE4F2562D1E88D003BC6C75FA9E9DA';
 v uuid; other uuid; evt uuid; r jsonb; o uuid:=gen_random_uuid(); i int;
 t timestamptz := '2026-01-07 13:12:00-05';
begin
 insert into public.magnet(id,customer_id,sn,magnet_config_cta_id)
 select -901799,9017,sn0,magnet_config_cta_id from public.magnet where customer_id=9017 limit 1;
 insert into public.hommio_card(sn,customer_id,box_id) select sn0,customer_id,id from public.hommio_box where customer_id=9017 limit 1;
 update sim_access.control set enabled=true;
 insert into public.hommio_action_def(key,label,active,toki_only) values ('monthly_nfc_goal','Monthly',true,false) on conflict(key) do update set active=true;
 update public.hommio_brand_action set enabled=false where customer_id=9017;
 insert into public.hommio_brand_action(customer_id,action_key,points,enabled,earning_points_published_at)
 values(9017,'monthly_nfc_goal',15,true,now()-interval '1 day')
 on conflict(customer_id,action_key) do update set enabled=true,points=15,max_points=null,earning_points_published_at=now()-interval '1 day';
 v:=(public.hommio_sim_enter(sn0,'mobile-A',t,gen_random_uuid())->>'token')::uuid;
 other:=(public.hommio_sim_enter(sn0,'mobile-B',t,gen_random_uuid())->>'token')::uuid;
 for i in 1..4 loop
   evt:=gen_random_uuid();
   perform sim_access.record_action(sn0,v,evt,'0','events.open_card','{"source":"registered_card"}',now());
   perform sim_access.record_action(sn0,v,evt,'0','events.open_card','{"source":"registered_card"}',now());
   r:=public.hommio_sim_features('earn-actions',jsonb_build_object('sn',sn0,'token',other,'ms',1));
   if r#>>'{tasks,0,progress}' is distinct from i::text or
      r#>>'{tasks,0,state}' is distinct from (case when i=4 then 'limited' else 'available' end) then raise exception 'progress % %',i,r;end if;
 end loop;
 if sim_access.read_state(sn0,v)->>'points' is distinct from '15' then raise exception 'monthly award';end if;
 begin
   perform sim_access.apply_action(sn0,v,o,2,'coupon.claim',jsonb_build_object('id',o,'threshold',100),now());
   raise exception 'insufficient claim accepted';
 exception when invalid_parameter_value then null;end;
 for i in 1..2 loop
   perform sim_access.apply_action(sn0,v,o,2,'coupon.claim',jsonb_build_object('id',o,'threshold',15),now());
 end loop;
 if sim_access.read_state(sn0,other)->>'points' is distinct from '0' or not ((sim_access.read_state(sn0,v)->'tickets')?o::text) then raise exception 'redeem once';end if;
 other:=(public.hommio_sim_enter(sn0,'mobile-B',t+interval '1 month',gen_random_uuid())->>'token')::uuid;
 r:=public.hommio_sim_features('earn-actions',jsonb_build_object('sn',sn0,'token',other,'ms',0));
 if r#>>'{tasks,0,progress}' is distinct from '0' then raise exception 'month reset';end if;
 if (select count(*) from sim_access.consumer_event where sn=sn0 and simulation and name='open_card')<>4 or
    exists(select from public.hommio_point_ledger where sn=sn0) or exists(select from public.hommio_event where sn=sn0)
 then raise exception 'scope or duplicate'; end if;
end $$;

do $$
declare
 sn0 constant text := 'VOL-O156-B02-02AE4F2562D1E88D003BC6C75FA9E9DA';
 v uuid; v2 uuid; r jsonb; i int; e uuid; token_args jsonb;
begin
 if has_function_privilege('anon','public.hommio_sim_features(text,jsonb)','execute')
 or has_function_privilege('authenticated','public.hommio_sim_features(text,jsonb)','execute')
 or not has_function_privilege('service_role','public.hommio_sim_features(text,jsonb)','execute')
 or has_table_privilege('anon','sim_access.login','select') then raise exception 'feature access';end if;
 for i in 0..4 loop
   v:=(public.hommio_sim_enter(sn0,'mobile-A','2027-03-12 08:00:00-05'::timestamptz+greatest(0,i-1)*interval '1 day',gen_random_uuid())->>'token')::uuid;
   perform sim_access.record_action(sn0,v,gen_random_uuid(),0,'events.open_card','{}',now());
   r:=public.hommio_sim_features('earn-actions',jsonb_build_object('sn',sn0,'token',v,'ms',1));
   if r#>>'{tasks,0,progress}' is distinct from greatest(1,i)::text or r#>>'{tasks,0,unit}' is distinct from 'days'
   then raise exception 'Eastern day or DST % %',i,r;end if;
 end loop;
 if sim_access.read_state(sn0,v)->>'points' is distinct from '15' then raise exception 'daily goal';end if;
 begin
   perform sim_access.apply_action(sn0,v,gen_random_uuid(),0,'coupon.claim',
     jsonb_build_object('id',gen_random_uuid(),'threshold',1,'expiresAt','2027-03-01T00:00:00Z'),now());
   raise exception 'expired coupon accepted';
 exception when invalid_parameter_value then null;end;
 update public.customer_shopify_config set status='active',shop_domain='b02.myshopify.com' where customer_id=9017;
 token_args:=jsonb_build_object('sn',sn0,'token',v,'shop_domain','b02.myshopify.com','verifier','qa','state_hash','state','browser_hash','proof');
 if public.hommio_sim_features('start',token_args) is null then raise exception 'OAuth start';end if;
 if public.hommio_sim_features('consume',token_args||'{"browser_hash":"foreign"}') is not null then raise exception 'wrong proof accepted';end if;
 if public.hommio_sim_features('consume',token_args)->>'visit_token' is distinct from v::text then raise exception 'return';end if;
 if public.hommio_sim_features('consume',token_args) is not null then raise exception 'replayed login';end if;
 token_args:=token_args||'{"customer":"gid://shopify/Customer/3001","hash":"testcredential"}';
 if public.hommio_sim_features('bind',token_args||'{"shop_domain":"other.myshopify.com"}') is not null then raise exception 'shop mismatch';end if;
 if public.hommio_sim_features('bind',token_args) is null then raise exception 'bind';end if;
 if public.hommio_sim_features('me',token_args)->>'connected' is distinct from 'true' then raise exception 'missing login';end if;
 v2:=(public.hommio_sim_enter(sn0,'mobile-B','2027-03-16 11:03:00-04',gen_random_uuid())->>'token')::uuid;
 if public.hommio_sim_features('me',token_args||jsonb_build_object('token',v2))->>'connected' is distinct from 'false'
 or public.hommio_sim_features('me',token_args-'hash')->>'connected' is distinct from 'false' then raise exception 'identity crossed device';end if;
 update sim_access.control set enabled=false;
 if public.hommio_sim_features('me',token_args) is not null then raise exception 'disabled';end if;
 update sim_access.control set enabled=true;
 if public.hommio_sim_features('context',token_args) is not null then raise exception 'visit reused';end if;
 if exists(select from public.hommio_device_session where sn=sn0) or exists(select from public.hommio_device_oauth where sn=sn0)
 then raise exception 'live login touched';end if;
end $$;

-- Exercise the two configured thresholds without creating a real code or preloading a balance.
-- The preceding cases leave 15 points in the household. Each additional test month has four distinct days.
do $$
declare sn0 constant text:='VOL-O156-B02-02AE4F2562D1E88D003BC6C75FA9E9DA';
 v uuid; m int; d int; balance int; cost int; ticket uuid; evt uuid; at_time timestamptz;
begin
 for m in 2..27 loop
   for d in 1..4 loop
     at_time:= ('2027-03-05 12:00:00'::timestamp+make_interval(months=>m-1,days=>d)) at time zone 'America/New_York';
     v:=(public.hommio_sim_enter(sn0,'mobile-C',at_time,gen_random_uuid())->>'token')::uuid;
     evt:=gen_random_uuid();
     perform sim_access.record_action(sn0,v,evt,0,'events.open_card','{}',now());
   end loop;
   balance:=(sim_access.read_state(sn0,v)->>'points')::int;
   if balance is distinct from (15*m-case when m>7 then 100 else 0 end) then raise exception 'unexpected balance %, %',m,balance;end if;
   if m in (6,7,26,27) then
     ticket:=gen_random_uuid();cost:=case when m<10 then 100 else 300 end;
     begin
       perform sim_access.apply_action(sn0,v,ticket,0,'coupon.claim',jsonb_build_object('id',ticket,'threshold',cost),now());
       if m in (6,26) then raise exception 'insufficient balance accepted';end if;
       perform sim_access.apply_action(sn0,v,ticket,0,'coupon.claim',jsonb_build_object('id',ticket,'threshold',cost),now());
       if sim_access.read_state(sn0,v)->>'points' is distinct from '5' then raise exception 'duplicate debit';end if;
     exception when invalid_parameter_value then
       if m not in (6,26) then raise;end if;
     end;
   end if;
 end loop;
 if exists(select from public.hommio_point_ledger where sn=sn0) then raise exception 'ordinary points changed';end if;
end $$;

-- Extra local task fixtures. Isolate from the control, ordinary event and shared-list cases.
savepoint extra_task_checks;
do $$
declare sn0 constant text:='VOL-O156-B02-02AE4F2562D1E88D003BC6C75FA9E9DA';
 v uuid; key0 text; item uuid:=gen_random_uuid(); attempt uuid:=gen_random_uuid();
 op uuid:=gen_random_uuid(); edit jsonb; recipe uuid:=gen_random_uuid(); a jsonb;
begin
 foreach key0 in array array['add_shopping_item','complete_recipe','connect_shopify'] loop
   insert into public.hommio_action_def(key,label,active,toki_only) values (key0,key0,true,false) on conflict(key) do update set active=true;
   insert into public.hommio_brand_action(customer_id,action_key,points,enabled,shopping_points_published_at,earning_points_published_at)
    values(9017,key0,5,true,case when key0='add_shopping_item' then now() end,case when key0<>'add_shopping_item' then now() end)
   on conflict(customer_id,action_key) do update set enabled=true,points=5,max_points=null,max_completions_per_day=null,
     shopping_points_published_at=excluded.shopping_points_published_at,earning_points_published_at=excluded.earning_points_published_at;
 end loop;
 v:=(public.hommio_sim_enter(sn0,'mobile-D','2030-03-10 08:00:00-04',gen_random_uuid())->>'token')::uuid;
 edit:=jsonb_build_object('action','batch','expected','{}'::jsonb,'changes',jsonb_build_array(jsonb_build_object('id',item,'action','add','label','oats')));
 perform public.hommio_sim_shopping(sn0,v,op,0,edit);
 perform public.hommio_sim_shopping(sn0,v,op,0,edit);
 if sim_access.read_state(sn0,v)->>'points' is distinct from '10' then raise exception 'list award';end if;
 perform sim_access.record_action(sn0,v,attempt,0,'operation.recipe_attempt',jsonb_build_object('recipe_id',recipe),now());
 begin
   perform sim_access.apply_action(sn0,v,attempt,1,'recipe.read',jsonb_build_object('recipeId',recipe),now());
   raise exception 'early recipe';
 exception when invalid_parameter_value then null;end;
 perform pg_sleep(5.05);
 perform sim_access.apply_action(sn0,v,attempt,5050,'recipe.read',jsonb_build_object('recipeId',recipe),now());
 if sim_access.read_state(sn0,v)->>'points' is distinct from '15' then raise exception 'recipe award lost';end if;
 a:=jsonb_build_object('sn',sn0,'token',v,'shop_domain','b02.myshopify.com','customer','gid://shopify/Customer/9017','hash','local-only');
 perform public.hommio_sim_features('bind',a);
 perform public.hommio_sim_features('bind',a);
 if sim_access.read_state(sn0,v)->>'points' is distinct from '20' then raise exception 'connect duplicated';end if;
 if exists(select from public.hommio_point_ledger where sn=sn0) then raise exception 'live ledger';end if;
end $$;
rollback to extra_task_checks;

-- A genuine registered-card open and a simulated open with the same UUID must remain distinguishable.
savepoint source_check;
do $$
declare sn0 constant text:='VOL-O156-B02-02AE4F2562D1E88D003BC6C75FA9E9DA';
 v uuid; e uuid:=gen_random_uuid(); t timestamptz:='2026-03-15 08:30:00-04';
begin
 v:=(public.hommio_sim_enter(sn0,'mobile-S',t,gen_random_uuid())->>'token')::uuid;
 perform sim_access.record_action(sn0,v,e,125,'events.open_card','{"source":"registered_card"}',clock_timestamp());
 perform public.hommio_record_card_open(9017,sn0,e);
 if (select count(*) from sim_access.consumer_event where sn=sn0 and id=e)<>2 or
    not exists(select from sim_access.consumer_event where sn=sn0 and id=e and not simulation and mode='live') or
    not exists(select from sim_access.consumer_event where sn=sn0 and id=e and simulation and mode='simulation'
      and device_id='mobile-S' and occurred_at=t+interval '125 milliseconds' and received_at is not null)
 then raise exception 'source flag / clock mismatch';end if;
end $$;
rollback to source_check;
