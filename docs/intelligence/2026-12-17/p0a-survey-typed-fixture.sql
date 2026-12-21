-- One local card with its own service and analysis permissions, both starting at setup.
begin;
do $$ declare store uuid; card_id uuid; test_sn constant text:='DEMO-P0A-TYPED'; use_name text;
begin
 select scope_id into strict store from hi.scope where customer_id=9017 and channel='dtc' and state='active' and scope_kind='store' and store_ref='hommio-p0a-demo.myshopify.com';
 insert into public.hommio_box(id,customer_id,order_id,box_code,capacity)
 select '90170000-0000-4000-8000-000000008301',9017,b.order_id,'P0A-TYPED-ONLY',1 from public.hommio_box b join public.hommio_card c on c.box_id=b.id and c.customer_id=b.customer_id where c.customer_id=9017 and c.sn='DEMO-P0A-DECLARED'
 on conflict(id) do nothing;
 if not exists(select from public.hommio_card where customer_id=9017 and sn=test_sn) then
  insert into public.magnet(sn,customer_id,magnet_config_cta_id) values(test_sn,9017,1);
  insert into public.hommio_card(customer_id,sn,magnet_id,box_id)
   select 9017,test_sn,m.id,'90170000-0000-4000-8000-000000008301' from public.magnet m cross join public.hommio_card src
   where (m.customer_id,m.sn)=(9017,test_sn) and (src.customer_id,src.sn)=(9017,'DEMO-P0A-QA');
 end if;
 insert into public.hommio_card_import(customer_id,box_id,source_ref,serials)
 select customer_id,box_id,'h06b-survey-typed-v1',array[test_sn] from public.hommio_card where (customer_id,sn)=(9017,test_sn)
 on conflict(customer_id,box_id,source_ref) do nothing;
 if not exists(select from public.hommio_sn_registered where (customer_id,channel,sn)=(9017,'dtc',test_sn)) then raise exception 'card not registered in demo box';end if;
 if not exists(select from hi.subject where (customer_id,channel,scope_id,kind,sn)=(9017,'dtc',store,'card',test_sn)) then
  insert into hi.subject(customer_id,channel,scope_id,kind,sn,opaque_ref,key_version,started_at)
  values(9017,'dtc',store,'card',test_sn,extensions.gen_random_bytes(32),1,statement_timestamp());
 end if;
 select id into strict card_id from hi.subject where (customer_id,channel,scope_id,kind,sn)=(9017,'dtc',store,'card',test_sn) and revoked_at is null;
 insert into hi.route(customer_id,channel,scope_id,sn,slot,version,starts_at) values(9017,'dtc',store,test_sn,'survey.submit',1,statement_timestamp()) on conflict do nothing;
 foreach use_name in array array['service','analysis'] loop
  insert into hi.permission(customer_id,channel,scope_id,subject_id,purpose,policy_version,basis_ref,revision,effective_at,available_at,expires_at,state)
  values(9017,'dtc',store,card_id,use_name,'local-survey-'||use_name||'-v1',gen_random_uuid(),1,statement_timestamp(),statement_timestamp(),statement_timestamp()+interval '30 days','allow') on conflict do nothing;
 end loop;
 insert into public.hommio_survey(id,customer_id,channel,title,starts_at,ends_at,points,max_points,lifecycle_state,sn_groups)
 values('90170000-0000-4000-8000-000000008302',9017,'dtc','Pantry choices and rating',now()-interval '1 minute',now()+interval '7 days',2,2,'scheduled',
 '[{"type":"custom","cardScope":"batches","batchIds":["90170000-0000-4000-8000-000000008301"],"filters":[],"exclusions":[]}]') on conflict(id) do nothing;
 insert into public.hommio_survey_question(id,survey_id,prompt,required,position,options,question_type,rating_scale)
 values('90170000-0000-4000-8000-000000008303','90170000-0000-4000-8000-000000008302','Which pantry flavors would you choose?',true,1,array['Vanilla','Cocoa','Mint'],'multiple_choice',null),
 ('90170000-0000-4000-8000-000000008304','90170000-0000-4000-8000-000000008302','How would you rate the selection?',true,2,array[]::text[],'rating',5) on conflict(id) do nothing;
 if exists(select from jsonb_array_elements(public.hommio_earn_surveys('DEMO-P0A-TRY',null)) x where x->>'id'='90170000-0000-4000-8000-000000008302') then raise exception 'unexpected trial card exposure';end if;
end $$;
commit;
