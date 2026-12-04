\set ON_ERROR_STOP on
begin;
-- Uses only the disposable local QA database copied from the SHOP-TEST fixture.
do $$begin
  if current_database()<>'hommio_toki_flow_1203' then raise exception 'Use the dedicated Toki QA database.'; end if;
end $$;
create function pg_temp.check_ok(b boolean, msg text) returns void language plpgsql as $$
begin if b is distinct from true then raise exception 'FAIL: %',msg; end if; raise notice 'PASS: %',msg; end $$;
-- Baseline fixture has two previously active brands. Exercise both the block and a new-brand activation.
insert into customer_shopify_config(customer_id,shop_domain,status,is_active) values(1,'qa.myshopify.com','active',true);
do $$begin
  begin perform hommio_toki_bind(1,'test-key',array['a']); raise exception 'Local switch accepted';
  exception when sqlstate '55000' then raise notice 'PASS: active Hommio program cannot switch'; end;
end $$;
delete from hommio_point_ledger where customer_id=1;
delete from hommio_brand_action where customer_id=1;
delete from hommio_coupon_unlock u using hommio_coupon c where u.coupon_id=c.id and c.customer_id=1;
do $$begin
  begin perform hommio_toki_bind(1,'test-key',array['a']); raise exception 'Inactive provider switch accepted';
  exception when sqlstate '55000' then raise notice 'PASS: choice persists after configuration and ledger removal'; end;
end $$;
-- Create a fresh program in this rollback-only fixture.
delete from hommio_points_provider where customer_id=1;
select hommio_toki_bind(1,'test-key',array['a']);
do $$begin
  begin update hommio_integration set status='rejected' where customer_id=1 and provider='toki'; raise exception 'Toki downgrade accepted';
  exception when sqlstate '55000' then raise notice 'PASS: health failure cannot switch a Toki brand to local'; end;
end $$;
select hommio_toki_bind(1,'new-test-key',array['a','b']);
do $$begin
  begin perform hommio_toki_bind(1,'unrelated',array['z']); raise exception 'Different Toki program accepted';
  exception when sqlstate '55000' then raise notice 'PASS: unrelated replacement key rejected'; end;
end $$;
select pg_temp.check_ok(fc_vault_resolve_secret('HOMMIO_TOKI_KEY_1')='new-test-key','failed key replacement preserved current test key');
select pg_temp.check_ok((select toki from hommio_card_program_context('SHOP-TEST-1')) and not (select toki from hommio_card_program_context('SHOP-TEST-3')) and not(select toki from hommio_card_program_context('SHOP-TEST-2')),'local and Amazon cards isolated');
insert into hommio_device_session(token_hash,customer_id,sn,shop_domain,shopify_customer_id,expires_at)
values(repeat('a',64),1,'SHOP-TEST-1','qa.myshopify.com','gid://shopify/Customer/11',now()+interval '1 hour'),
      (repeat('b',64),1,'SHOP-TEST-1','qa.myshopify.com','gid://shopify/Customer/22',now()+interval '1 hour');
select pg_temp.check_ok(hommio_toki_identity(1,'SHOP-TEST-1',repeat('a',64))->>'shopper'='gid://shopify/Customer/11' and hommio_toki_identity(2,'SHOP-TEST-1',repeat('a',64)) is null,'session bound to current member and brand');
select hommio_publish_program_points(1,'[{"key":"open_card","points":9,"enabled":true,"maxCompletionsPerDay":null,"expected":{"enabled":false,"points":null,"maxCompletionsPerDay":null}}]','[]',true);
do $$declare outcome jsonb; op uuid:=gen_random_uuid(); shopper text:='gid://shopify/Customer/11'; args jsonb:=jsonb_build_object('id',op,'name','open_card'); begin
 outcome:=hommio_toki_card_action('SHOP-TEST-1',repeat('a',64),shopper,'events',args);
 perform pg_temp.check_ok((outcome#>>'{awards,0,points}')::int=9,'configured action gives provider request for nine points');
 outcome:=hommio_toki_card_action('SHOP-TEST-1',repeat('a',64),shopper,'events',args);
 perform pg_temp.check_ok(outcome->'awards'='[]','duplicate action never issued twice');
 outcome:=hommio_toki_card_action('SHOP-TEST-1',null,null,'events',jsonb_build_object('id',gen_random_uuid(),'name','open_card'));
 perform pg_temp.check_ok(outcome->'awards'='[]','guest opens without award');
 outcome:=hommio_toki_card_action('SHOP-TEST-1',repeat('b',64),shopper,'events',jsonb_build_object('id',gen_random_uuid(),'name','open_card'));
 perform pg_temp.check_ok(outcome->'awards'='[]','mismatched shopper cannot earn');
 outcome:=hommio_toki_card_action('SHOP-TEST-1',repeat('b',64),'gid://shopify/Customer/22','events',jsonb_build_object('id',gen_random_uuid(),'name','open_card'));
 perform pg_temp.check_ok((outcome#>>'{awards,0,points}')::int=9,'second member on the same SN earns independently');
end $$;
do $$declare sid uuid; qid uuid; op uuid:=gen_random_uuid(); answers jsonb; output jsonb; cid uuid; begin
 insert into hommio_survey(customer_id,channel,title,starts_at,ends_at,points,repeat_days) values(1,'dtc','QA Tea',now()-interval '1 day',now()+interval '1 day',7,0) returning id into sid;
 insert into hommio_survey_question(survey_id,prompt,options,required) values(sid,'Tea?',array['Yes','No'],true) returning id into qid;
 answers:=jsonb_build_array(jsonb_build_object('questionId',qid,'option','Yes'));
 perform pg_temp.check_ok((hommio_toki_earn_surveys('SHOP-TEST-1',sid,null,null)#>>'{0,requiresLogin}')::boolean,'guest sees requested points and login requirement');
 output:=hommio_submit_toki_survey('SHOP-TEST-1',sid,op,answers,null,null,null);
 perform pg_temp.check_ok(output->>'state'='membership_required','paid guest submission refused');
 output:=hommio_submit_toki_survey('SHOP-TEST-1',sid,op,answers,repeat('a',64),'gid://shopify/Customer/11','VIP');
 perform pg_temp.check_ok((output->>'requested')::int=7,'completed survey produces one provider award');
 output:=hommio_submit_toki_survey('SHOP-TEST-1',sid,op,answers,repeat('a',64),'gid://shopify/Customer/11','VIP');
 perform pg_temp.check_ok((output->>'points')::int=0 and not output ? 'requested','repeat cannot reissue');
 perform pg_temp.check_ok(jsonb_array_length(hommio_toki_earn_surveys('SHOP-TEST-1',sid,repeat('b',64),'Standard'))=1,'other member can take the same survey');
 insert into hommio_dimension_def(key,label,channels,grain,filterable,requires) values('membership_tier','Membership tier',array['dtc'],'sn',true,'shopify_and_toki') on conflict do nothing;
 insert into hommio_toki_tier values(1,'VIP');
 insert into hommio_audience_rule(customer_id,owner_type,owner_id,kind,dimension_key,operator,value) values(1,'survey',sid,'dimension','membership_tier','eq','VIP');
 perform pg_temp.check_ok(hommio_toki_earn_surveys('SHOP-TEST-1',sid,repeat('b',64),'Standard')='[]','survey excludes different personal tier');
 insert into hommio_campaign(customer_id,channel,name,starts_at,ends_at,status) values(1,'dtc','VIP Tea',now()-interval '1 day',now()+interval '1 day','published') returning id into cid;
 insert into hommio_audience_rule(customer_id,owner_type,owner_id,kind,dimension_key,operator,value) values(1,'campaign',cid,'dimension','membership_tier','eq','VIP');
 insert into hommio_content_block(customer_id,owner_type,owner_id,block_type,payload) values(1,'campaign',cid,'hero','{"title":"VIP Tea"}');
 perform pg_temp.check_ok((hommio_toki_storefront_home('SHOP-TEST-1',repeat('a',64),'VIP')->'campaignIds') ? cid::text,'member sees targeted campaign');
 perform pg_temp.check_ok(not ((hommio_toki_storefront_home('SHOP-TEST-1',null,'VIP')->'campaignIds') ? cid::text),'guest cannot impersonate VIP');
 perform pg_temp.check_ok(not ((hommio_toki_storefront_home('SHOP-TEST-1',repeat('b',64),'Standard')->'campaignIds') ? cid::text),'other member cannot see VIP campaign');
 perform pg_temp.check_ok((hommio_campaign_v11_options(1,'dtc')->>'dimensions') like '%VIP%' and hommio_survey_target_options(1,'dtc')::text like '%VIP%','brand sees provider-observed tier in both selectors');
 perform pg_temp.check_ok(not exists(select from hommio_point_ledger where customer_id=1),'no Toki earnings are booked in local ledger');
end $$;
do $$declare rid uuid; a jsonb; b jsonb; outcome jsonb; begin
 insert into public.hommio_recipe(customer_id,title,body,owner) values(1,'QA isolated time','read','brand') returning id into rid;
 insert into public.hommio_recipe_channel(customer_id,channel,recipe_id,enabled) values(1,'dtc',rid,true);
 perform hommio_publish_program_points(1,'[{"key":"complete_recipe","points":3,"enabled":true,"maxCompletionsPerDay":null,"expected":{"enabled":false,"points":null,"maxCompletionsPerDay":null}}]','[]',true);
 a:=hommio_toki_card_action('SHOP-TEST-1',repeat('a',64),'gid://shopify/Customer/11','recipe-read',jsonb_build_object('recipeId',rid))#>'{result,attempt}';
 b:=hommio_toki_card_action('SHOP-TEST-1',repeat('b',64),'gid://shopify/Customer/22','recipe-read',jsonb_build_object('recipeId',rid))#>'{result,attempt}';
 perform pg_sleep(5.05);
 outcome:=hommio_toki_card_action('SHOP-TEST-1',repeat('a',64),'gid://shopify/Customer/11','recipe-read',jsonb_build_object('recipeId',rid,'attempt',a));
 perform pg_temp.check_ok((outcome#>>'{awards,0,points}')::int=3,'reader A completes despite simultaneous reader B');
 outcome:=hommio_toki_card_action('SHOP-TEST-1',repeat('b',64),'gid://shopify/Customer/22','recipe-read',jsonb_build_object('recipeId',rid,'attempt',b));
 perform pg_temp.check_ok((outcome#>>'{awards,0,points}')::int=3,'reader B completes independently');
end $$;
do $$declare k text; req jsonb:='[]'; op uuid:=gen_random_uuid(); result jsonb; product uuid; h text:=repeat('a',64); actor text:='gid://shopify/Customer/11'; i integer; begin
 foreach k in array array['add_shopping_item','purchase_cta_click','click_recommended_product','connect_shopify','first_nfc_tap','monthly_nfc_goal'] loop
   req:=req||jsonb_build_array(jsonb_build_object('key',k,'points',5,'enabled',true,'maxCompletionsPerDay',null,
     'expected',jsonb_build_object('enabled',false,'points',null,'maxCompletionsPerDay',null)));
 end loop;
 perform hommio_publish_program_points(1,req,'[]',true);
 req:=jsonb_build_object('id',gen_random_uuid(),'operationId',op,'label','QA ginger');
 result:=hommio_toki_card_action('SHOP-TEST-1',h,actor,'shopping',req);
 perform pg_temp.check_ok((result#>>'{awards,0,points}')::integer=5,'new shopping item sends configured amount');
 result:=hommio_toki_card_action('SHOP-TEST-1',h,actor,'shopping',req);
 perform pg_temp.check_ok(result->'awards'='[]','repeated shopping edit produces no award');
 insert into hommio_product(customer_id,channel,external_id,title,url,status) values(1,'dtc',gen_random_uuid()::text,'QA Tea','https://qa.example/tea','active') returning hommio_product.id into product;
 insert into hommio_product_list(customer_id,channel) values(1,'dtc') on conflict do nothing;
 insert into hommio_product_list_item(list_id,customer_id,channel,product_id,position) select l.id,1,'dtc',product,981 from hommio_product_list l where l.customer_id=1 and l.channel='dtc';
 foreach k in array array['purchase_cta_click','recommendation_click'] loop
   result:=hommio_toki_card_action('SHOP-TEST-1',h,actor,'events',jsonb_build_object('id',gen_random_uuid(),'name',k,'product_id',product));
   perform pg_temp.check_ok((result#>>'{awards,0,points}')::integer=5,'eligible product click '||k);
 end loop;
 result:=hommio_toki_card_action('SHOP-TEST-1',h,actor,'connect_shopify',jsonb_build_object('id',gen_random_uuid()));
 perform pg_temp.check_ok(result#>>'{awards,0,key}'='connect_shopify','bound customer gets one connection award');
 result:=hommio_toki_card_action('SHOP-TEST-1',h,actor,'connect_shopify',jsonb_build_object('id',gen_random_uuid()));
 perform pg_temp.check_ok(result->'awards'='[]','reconnect cannot re-earn');
 for i in 1..4 loop
   result:=hommio_toki_card_action('SHOP-TEST-1',h,actor,'events',jsonb_build_object('id',gen_random_uuid(),'name','open_card'));
 end loop;
 perform pg_temp.check_ok((select count(*) from hommio_toki_action_once where customer_id=1 and shopper=actor and action_key='monthly_nfc_goal')=1,'monthly opening award belongs to member');
 perform pg_temp.check_ok((select count(*) from hommio_toki_action_once where customer_id=1 and shopper=actor and action_key='first_nfc_tap')=0,'earlier signed openings never become a first tap after publishing');
 insert into hommio_device_session(token_hash,customer_id,sn,shop_domain,shopify_customer_id,expires_at)
 values(repeat('c',64),1,'SHOP-TEST-1','qa.myshopify.com','gid://shopify/Customer/33',now()+interval '1 hour');
 result:=hommio_toki_card_action('SHOP-TEST-1',repeat('c',64),'gid://shopify/Customer/33','events',jsonb_build_object('id',gen_random_uuid(),'name','open_card'));
 perform pg_temp.check_ok(jsonb_array_length(result->'awards')=1 and result#>>'{awards,0,key}'='first_nfc_tap','first opening reserves just the first-tap reward');
 result:=hommio_toki_card_action('SHOP-TEST-1',repeat('c',64),'gid://shopify/Customer/33','events',jsonb_build_object('id',gen_random_uuid(),'name','open_card'));
 perform pg_temp.check_ok(jsonb_array_length(result->'awards')=1 and result#>>'{awards,0,key}'='open_card','later opening can reserve the ordinary reward');
 perform pg_temp.check_ok((select count(*) from hommio_toki_action_once where customer_id=1 and shopper='gid://shopify/Customer/33' and action_key='first_nfc_tap')=1,'first signed opening awarded once to a new member');
 insert into hommio_device_session(token_hash,customer_id,sn,shop_domain,shopify_customer_id,expires_at)
 values(repeat('d',64),1,'SHOP-TEST-1','qa.myshopify.com','gid://shopify/Customer/44',now()+interval '1 hour');
 insert into hommio_event(customer_id,sn,channel,name,occurred_at,properties)
 select 1,'SHOP-TEST-1','dtc','open_card',now(),'{"toki_shopper":"gid://shopify/Customer/44"}'::jsonb from generate_series(1,3);
 result:=hommio_toki_card_action('SHOP-TEST-1',repeat('d',64),'gid://shopify/Customer/44','events',jsonb_build_object('id',gen_random_uuid(),'name','open_card'));
 perform pg_temp.check_ok(jsonb_array_length(result->'awards')=2
   and result#>>'{awards,0,key}'='open_card' and result#>>'{awards,1,key}'='monthly_nfc_goal','fourth opening can reserve ordinary and monthly rewards together');

end $$;
rollback;
