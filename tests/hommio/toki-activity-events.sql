\set ON_ERROR_STOP on
begin;
do $$ begin if current_database() !~ '^hommio_toki_activity_20261205(_[0-9]+)?$' then raise exception 'Use the isolated TOKI activities database';end if; end $$;
insert into public.customer_shopify_config(customer_id,shop_domain,status,access_token_ref)
values (1,'qa.myshopify.com','active','fixture-shopify-ref');
insert into public.hommio_integration(customer_id,provider,status,secret_ref,toki_shop_domain) values(1,'toki','ready','qa-ref','qa.myshopify.com');
insert into public.hommio_brand_action(customer_id,action_key,points,enabled,max_completions_per_day,earning_points_published_at)
  values (1,'complete_recipe',10,true,2,now());
do $$
declare rule record;ev record;op uuid:=gen_random_uuid(); survey uuid:=gen_random_uuid(); first_version bigint;
begin
 select * into strict rule from public.hommio_claim_toki_rule(1);
 if exists(select from public.hommio_claim_toki_rule(1)) then raise exception 'concurrent rule claim';end if;
 if not public.hommio_toki_rule_mark_write(rule.id,rule.lease,rule.version) then raise exception 'rule write';end if;
 perform public.hommio_finish_toki_rule(rule.id,rule.lease,rule.version,'A',true,false);
 insert into public.hommio_toki_action_once(customer_id,action_key,operation_id,shopper,subject) values (1,'complete_recipe',gen_random_uuid(),'legacy','recipe');
 if exists(select from public.hommio_toki_activity_event) then raise exception 'Old RPC produced a second award';end if;
 perform set_config('hommio.toki_activity_delivery','native',true);
 insert into public.hommio_toki_action_once(customer_id,action_key,operation_id,shopper,subject) values (1,'complete_recipe',op,'shopper','recipe');
 select * into strict ev from public.hommio_claim_toki_event(1,'complete_recipe',op);
 if ev.activity_id<>'A' or ev.verify_only then raise exception 'event snapshot'; end if;
 if not public.hommio_toki_event_mark_send(ev.id,ev.lease) then raise exception 'event send';end if;
 perform public.hommio_finish_toki_event(ev.id,ev.lease,'verify',null);
 update public.hommio_toki_activity_event set next_at=now();
 select * into strict ev from public.hommio_claim_toki_event(1,'complete_recipe',op);
 if not ev.verify_only or public.hommio_toki_event_mark_send(ev.id,ev.lease) then raise exception 'ambiguous replay';end if;
 perform public.hommio_finish_toki_event(ev.id,ev.lease,'confirmed','vendor-receipt');
 if exists(select from public.hommio_claim_toki_event(1,'complete_recipe',op)) then raise exception 'duplicate confirmed event';end if;
 op:=gen_random_uuid();
 insert into public.hommio_toki_action_once(customer_id,action_key,operation_id,shopper,subject) values (1,'complete_recipe',op,'shopper','second-recipe');
 update public.hommio_brand_action set points=15 where customer_id=1;
 if exists(select from public.hommio_claim_toki_rule(1)) then raise exception 'updated the price before delivering an older occurrence';end if;
 select * into strict ev from public.hommio_claim_toki_event(1,'complete_recipe',op);
 if not public.hommio_toki_event_mark_send(ev.id,ev.lease) then raise exception 'older occurrence must use its original price';end if;
 perform public.hommio_finish_toki_event(ev.id,ev.lease,'confirmed','second-receipt');
 select * into strict rule from public.hommio_claim_toki_rule(1);
 update public.hommio_brand_action set enabled=false where customer_id=1;
 if public.hommio_toki_rule_mark_write(rule.id,rule.lease,rule.version) then raise exception 'outdated revision';end if;
 perform public.hommio_finish_toki_rule(rule.id,rule.lease,rule.version,'A',true,false);
 select * into strict rule from public.hommio_claim_toki_rule(1);
 if rule.desired->>'enabled'<>'false' or rule.external_id<>'A' then raise exception 'disable superseded';end if;
 insert into public.hommio_survey(id,customer_id,channel,title,points,max_points,lifecycle_state) values(survey,1,'dtc','QA survey',5,10,'scheduled');
 if not exists(select from public.hommio_toki_activity_rule where rule_key='survey:'||survey) then raise exception 'survey mapping';end if;
 select * into strict rule from public.hommio_claim_toki_rule(1);
 perform public.hommio_toki_unsupported_rule(rule.id,rule.lease,rule.version);
 if public.hommio_toki_activity_status(1)->'rules'->>'complete_survey' is distinct from 'unsupported'
   or exists(select from public.hommio_claim_toki_rule(1)) then raise exception 'unsupported cap must be visible and wait for correction';end if;
 update public.hommio_survey set max_points=15 where id=survey;
 if public.hommio_toki_activity_status(1)->'rules'->>'complete_survey' is distinct from 'pending' then raise exception 'corrected cap was not requeued';end if;
 op:=gen_random_uuid();
 insert into public.hommio_event(customer_id,channel,name,properties,occurred_at) values (1,'dtc','complete_survey',
   jsonb_build_object('survey_id',survey,'toki_shopper','shopper','operation_id',op),'2026-12-04T23:45:00Z');
 select version into first_version from public.hommio_toki_activity_rule where rule_key='survey:'||survey;
 update public.hommio_survey set points=10,max_points=30 where id=survey;
 select * into strict rule from public.hommio_claim_toki_rule(1);
 if rule.version<>first_version or rule.desired->>'points'<>'5' then raise exception 'overwrote unsynced historical terms';end if;
 if not public.hommio_toki_rule_mark_write(rule.id,rule.lease,rule.version) then raise exception 'historical earned revision cannot publish';end if;
 perform public.hommio_finish_toki_rule(rule.id,rule.lease,rule.version,'survey-activity',true,false);
 select * into strict ev from public.hommio_claim_toki_event(1,'survey:'||survey,op);
 if ev.subject<>survey::text or ev.occurred_at<>'2026-12-04T23:45:00Z'::timestamptz then raise exception 'survey occurrence lost its subject or time';end if;
 perform public.hommio_toki_event_mark_send(ev.id,ev.lease);
 perform public.hommio_finish_toki_event(ev.id,ev.lease,'confirmed','survey-receipt');
 if not exists(select from public.hommio_claim_toki_rule(1) where desired->>'points'='10') then raise exception 'new survey terms not published after old occurrence';end if;
 update public.customer_shopify_config set shop_domain='other.myshopify.com' where customer_id=1;
 if exists(select from public.hommio_claim_toki_rule(1)) then raise exception 'shop isolation';end if;
 if public.hommio_toki_activity_status(1)->'rules'<>'{}'::jsonb or has_table_privilege('authenticated','public.hommio_toki_activity_event','select')
  or has_function_privilege('anon','public.hommio_claim_toki_event(bigint,text,uuid)','execute') then raise exception 'event isolation';end if;
 raise notice 'PASS rule version, action occurrence, unknown completion retry, same-store isolation and survey mapping';
end $$;
rollback;
