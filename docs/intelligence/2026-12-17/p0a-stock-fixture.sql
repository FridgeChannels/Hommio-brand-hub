-- Each run uses a fresh, isolated box and two formal surveys visible only to its card.
begin;
select set_config('hommio.stock_card',:'card_sn',true);
do $$ declare card text:=current_setting('hommio.stock_card'); box uuid:=gen_random_uuid(); store uuid; sub uuid; survey uuid; use_name text; title text;
begin
 if card !~ '^DEMO-P0A-STOCK-[A-Z0-9]{1,14}$' then raise exception 'Invalid local fixture card';end if;
 select scope_id into strict store from hi.scope where customer_id=9017 and channel='dtc' and scope_kind='store' and state='active' and store_ref='hommio-p0a-demo.myshopify.com';
 insert into public.hommio_box(id,customer_id,order_id,box_code,capacity)
 select box,9017,b.order_id,card,1 from public.hommio_card c join public.hommio_box b on (b.customer_id,b.id)=(9017,c.box_id) where c.customer_id=9017 and c.sn='DEMO-P0A-QA';
 insert into public.magnet(sn,customer_id,magnet_config_cta_id) values(card,9017,1);
 insert into public.hommio_card(customer_id,sn,magnet_id,box_id) select 9017,card,id,box from public.magnet where customer_id=9017 and sn=card;
 insert into public.hommio_card_import(customer_id,box_id,source_ref,serials) values(9017,box,card,array[card]);
 insert into hi.subject(customer_id,channel,scope_id,kind,sn,opaque_ref,key_version,started_at) values(9017,'dtc',store,'card',card,extensions.gen_random_bytes(32),1,statement_timestamp()) returning id into sub;
 insert into hi.route(customer_id,channel,scope_id,sn,slot,version,starts_at) values(9017,'dtc',store,card,'survey.submit',1,statement_timestamp());
 foreach use_name in array array['service','analysis'] loop
  insert into hi.permission(customer_id,channel,scope_id,subject_id,purpose,policy_version,basis_ref,revision,effective_at,available_at,expires_at,state)
  values(9017,'dtc',store,sub,use_name,'local-survey-'||use_name||'-v1',gen_random_uuid(),1,statement_timestamp(),statement_timestamp(),statement_timestamp()+interval '30 days','allow');
 end loop;
 foreach title in array array['Household stock check','Update household stock'] loop
  insert into public.hommio_survey(customer_id,channel,title,starts_at,ends_at,points,max_points,lifecycle_state,sn_groups)
  values(9017,'dtc',title,now()-interval '1 minute',now()+interval '7 days',1,1,'scheduled',
   jsonb_build_array(jsonb_build_object('type','custom','cardScope','batches','batchIds',jsonb_build_array(box),'filters','[]'::jsonb,'exclusions','[]'::jsonb))) returning id into survey;
  insert into public.hommio_survey_question(survey_id,prompt,required,position,options,question_type)
  values(survey,'Does your household still have vanilla oat bites, or are you ready to restock?',true,1,array['We still have enough','We are ready to restock','Unsure'],'single_choice');
 end loop;
end $$;
commit;
