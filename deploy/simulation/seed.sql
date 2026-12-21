\set ON_ERROR_STOP on
begin;
do $$ begin if current_database()<>'hommio_simulation' or exists(select from public.customer) then raise exception 'Empty simulation database required'; end if; end $$;
do $$ begin if current_database()<>'hommio_simulation' then raise exception 'Simulation only';end if;end $$;
insert into public.hommio_dimension_def (key, label, channels, grain) values
  ('batch', 'Batch', array['dtc', 'amazon'], 'box'),
  ('shopping_ingredient', 'Shopping list ingredient', array['dtc', 'amazon'], 'sn'),
  ('survey_answer', 'Survey answer', array['dtc', 'amazon'], 'sn'),
  ('city', 'City', array['dtc', 'amazon'], 'sn'),
  ('device', 'Device', array['dtc', 'amazon'], 'sn'),
  ('visited', 'Visited', array['dtc', 'amazon'], 'sn'),
  ('product_click', 'Product click', array['dtc', 'amazon'], 'sn'),
  ('visit_time', 'Visit time', array['dtc', 'amazon'], 'sn'),
  ('hommio_action', 'Hommio action', array['dtc', 'amazon'], 'sn')
on conflict (key) do nothing;

insert into public.hommio_action_def (key, label) values
  ('open_card', 'Open card'),
  ('complete_survey', 'Complete survey'),
  ('add_shopping_item', 'Add shopping list item'),
  ('click_recommended_product', 'Click recommended product'),
  ('claim_coupon', 'Claim coupon')
on conflict (key) do nothing;
insert into public.customer(id,nickname,status) values(9017,'Hommio Simulation',1);
insert into public.hommio_brand_setting(customer_id,brand_name) values(9017,'Hommio Simulation');
insert into public."order"(id,order_no,customer_id) values(9017,'SIM-REGISTRATION',9017);
insert into public.hommio_box(customer_id,order_id,box_code,capacity) values(9017,9017,'SIM-BOX',1000);
insert into public.hommio_order_channel(order_id,customer_id,channel) values(9017,9017,'dtc');
insert into public.magnet(id,sn,customer_id,magnet_config_cta_id) values(99017,'SIM-HOME-0001',9017,1),(99018,'SIM-HOME-0002',9017,1);
insert into public.hommio_card(customer_id,sn,magnet_id,box_id) select 9017,m.sn,m.id,b.id from public.magnet m cross join public.hommio_box b where m.customer_id=9017 and b.customer_id=9017;
insert into public.hommio_product(id,customer_id,channel,external_id,title,status,handle,price,image_url)
 values('90170000-0000-4000-8000-000000000001',9017,'dtc','gid://shopify/Product/90171','Vanilla Oat Bites','active','vanilla-oat-bites','12.50','https://sim.hommio.ai/media/mosh/blueberry-bar.webp');
insert into public.hommio_campaign(id,customer_id,channel,name,starts_at,ends_at,status,priority) values('90170000-0000-4000-8000-000000000011',9017,'dtc','Vanilla launch',now()-interval '1 day',now()+interval '2 years','published',1);
insert into public.hommio_content_block(customer_id,owner_type,owner_id,block_type,payload)
 values(9017,'campaign','90170000-0000-4000-8000-000000000011','hero','{"title":"Vanilla launch","imageUrl":"https://sim.hommio.ai/media/mosh/blueberry-bar.webp","destinationType":"product","productId":"90170000-0000-4000-8000-000000000001","ctaLabel":"Explore vanilla"}');
do $$
declare sc uuid;sub uuid; sn_ref text; stamp timestamptz:=statement_timestamp();
begin
 insert into hi.scope(customer_id,channel,provider,account_ref,store_ref,scope_kind,state) values(9017,'dtc','shopify','sim','simulation.invalid','store','active') returning scope_id into sc;
 insert into hi.control(customer_id,channel,scope_id,placement,feature,mode,revision,limits,approved_by,effective_at)
 values(9017,'dtc',sc,'registered_card','p0a','observe',1,'{"environment":"live"}',gen_random_uuid(),stamp);
 foreach sn_ref in array array['SIM-HOME-0001','SIM-HOME-0002'] loop
 insert into hi.subject(customer_id,channel,scope_id,kind,sn,opaque_ref,key_version,started_at) values(9017,'dtc',sc,'card',sn_ref,extensions.digest(sn_ref,'sha256'),1,stamp) returning id into sub;
 insert into hi.route(customer_id,channel,scope_id,sn,slot,version,starts_at) values(9017,'dtc',sc,sn_ref,'p0a.collect',1,stamp);
 insert into hi.permission(customer_id,channel,scope_id,subject_id,purpose,policy_version,basis_ref,revision,effective_at,available_at,expires_at,state)
 values(9017,'dtc',sc,sub,'analysis','p0a-actions-analysis-v1',gen_random_uuid(),1,stamp,stamp,stamp+interval '2 years','allow');
 end loop;
 insert into hi.definition(customer_id,channel,scope_id,domain,namespace,code,version,subject_kind,data_type,allowed_uses,operators,rule_hash,schema_spec,valid_from,description)
 values(9017,'dtc',sc,'event','p0a','consumer_action',1,'card','object',array['analysis'],'{}',extensions.digest('p0a-observation-v1','sha256'),'{}',stamp,'Isolated simulated card');
end $$;
commit;
