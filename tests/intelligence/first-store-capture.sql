-- Only the disposable local database created by first-store-upgrade.py.
do $test$
declare k bigint; sn_ref text; sc uuid; sub uuid; stamp timestamptz:=statement_timestamp(); op uuid:=gen_random_uuid();
 qturn uuid:=gen_random_uuid(); receipt uuid; g uuid:=gen_random_uuid(); rule jsonb:='{"include":[{"metric":"pending","min":1}],"exclude":[]}';
 props jsonb:=jsonb_build_object('surface','home','visit',gen_random_uuid()); result jsonb;
begin
 if current_database() !~ '^h02t_release_[0-9a-f]{12}$' then raise exception 'Local release database required';end if;
 select c.customer_id,c.sn into strict k,sn_ref from public.hommio_card c cross join lateral public.hommio_card_context(c.sn) x
 where x.customer_id=c.customer_id and x.channel='dtc' limit 1;
 if public.hommio_p0a_observe(k,sn_ref,null,'live',null,null,null,null)->>'enabled' is distinct from 'false' then raise exception 'Unexpected default';end if;
 insert into hi.scope(customer_id,channel,provider,account_ref,store_ref,scope_kind,state) values(k,'dtc','shopify','local-check','release-test.invalid','store','active') returning scope_id into sc;
 insert into hi.control(customer_id,channel,scope_id,placement,feature,mode,revision,limits,approved_by,effective_at)
 values(k,'dtc',sc,'registered_card','p0a','observe',1,'{"environment":"live"}',gen_random_uuid(),stamp);
 insert into hi.subject(customer_id,channel,scope_id,kind,sn,opaque_ref,key_version,started_at) values(k,'dtc',sc,'card',sn_ref,extensions.digest(sn_ref,'sha256'),1,stamp) returning id into sub;
 insert into hi.route(customer_id,channel,scope_id,sn,slot,version,starts_at) values(k,'dtc',sc,sn_ref,'p0a.collect',1,stamp);
 if public.hommio_p0a_observe(k,sn_ref,sc,'live',null,null,null,null)->>'enabled' is distinct from 'false' then raise exception 'Missing use allowed';end if;
 insert into hi.permission(customer_id,channel,scope_id,subject_id,purpose,policy_version,basis_ref,revision,effective_at,available_at,expires_at,state)
 values(k,'dtc',sc,sub,'analysis','p0a-actions-analysis-v1',gen_random_uuid(),1,stamp,stamp,stamp+interval '1 day','allow');
 insert into hi.definition(customer_id,channel,scope_id,domain,namespace,code,version,subject_kind,data_type,allowed_uses,operators,rule_hash,schema_spec,valid_from,description)
 values(k,'dtc',sc,'event','p0a','consumer_action',1,'card','object',array['analysis'],'{}',extensions.digest('p0a-observation-v1','sha256'),'{}',stamp,'First-party card action');
 result:=public.hommio_p0a_observe(k,sn_ref,sc,'live',op,'surface_open',stamp,props);
 if result->>'eventId' is distinct from op::text or result is distinct from public.hommio_p0a_observe(k,sn_ref,sc,'live',op,'surface_open',stamp,props)
 or (select count(*) from hi.p0a_readable_action where customer_id=k and scope_id=sc and action_id=op)<>1 then raise exception 'Receipt or action mismatch';end if;
 if public.hommio_first_profile(k,sc,'card',sn_ref,'live',null)#>>'{timeline,0,id}' is distinct from op::text
 or public.hommio_first_profile(k,sc,'card',sn_ref,'live',null)#>>'{features,0,count}' is distinct from '1' then raise exception 'First store card profile missing';end if;
 if public.hommio_p0a_observe(k,sn_ref,gen_random_uuid(),'live',null,null,null,null)->>'enabled' is distinct from 'false' then raise exception 'Wrong store';end if;
 if nullif(public.hommio_p0a_observe(k,sn_ref,sc,'live',null,null,null,null)->>'browserScope','') is null then raise exception 'Missing card-scoped browser namespace';end if;
 result:=public.hommio_p0a_observe(k,sn_ref,sc,'live',gen_random_uuid(),'coupon_visible',stamp,
   jsonb_build_object('surface','coupons','visit',gen_random_uuid(),'browser',gen_random_uuid(),'ref',gen_random_uuid()));
 if result->>'enabled' is distinct from 'true' then raise exception 'Coupon impression missing';end if;
 begin
  perform public.hommio_p0a_observe(k,sn_ref,sc,'live',gen_random_uuid(),'surface_open',stamp,props||'{"browser":"invalid"}'::jsonb);
  raise exception 'Invalid browser accepted';
 exception when invalid_parameter_value then null; end;
 if public.hommio_first_store_groups(k,sc,'save',g,0,'Pending',rule)->>'version' is distinct from '1' then raise exception 'Save rule';end if;
 result:=public.hommio_first_store_groups(k,sc,'refresh',g,1,null,null);
 if (result->>'unknown')::int is distinct from 1 then raise exception 'Separate list purpose required';end if;
 if public.hommio_first_store_groups(k,sc,'refresh',g,1,null,null)->>'changes' is distinct from '0' then raise exception 'Duplicate member change';end if;
 if public.hommio_first_store_groups(k,gen_random_uuid(),'list',null,null,null,null) is not null then raise exception 'Cross-store read';end if;
 insert into hi.permission(customer_id,channel,scope_id,subject_id,purpose,policy_version,basis_ref,revision,effective_at,available_at,expires_at,state,source_bases,supersedes)
 select k,'dtc',sc,sub,'analysis','source-set-v1',gen_random_uuid(),2,stamp,stamp,stamp+interval '1 day','allow',
 jsonb_build_object('p0a-actions-analysis-v1',basis_ref,'p0b-list-analysis-v1',gen_random_uuid(),'p0a-quikr-analysis-v1',gen_random_uuid()),id from hi.permission where subject_id=sub and revision=1;
 delete from public.hommio_list_item where customer_id=k and sn=sn_ref;
 insert into public.hommio_list_item(customer_id,sn,label,created_at) values(k,sn_ref,'Synthetic release item',stamp);
 result:=public.hommio_first_store_groups(k,sc,'refresh',g,1,null,null);
 if hi.refresh_first_store_groups(k,sc) is distinct from 1 then raise exception 'Expected a scheduled group';end if;
 if hi.refresh_first_store_groups(k,gen_random_uuid()) is distinct from 0 then raise exception 'Wrong store scheduled';end if;
 if result->>'included' is distinct from '1' then raise exception 'Actual pending item not represented: %',result;end if;
 insert into hi.route(customer_id,channel,scope_id,sn,slot,version,starts_at) values(k,'dtc',sc,sn_ref,'quikr.turn',1,stamp);
 perform hi.install_first_store_intent(k,sc);
 result:=public.hommio_first_quikr_conversation(k,'dtc',sn_ref,repeat('2',64),'open',null,null);
 if result->>'state' is distinct from 'open' then raise exception 'Expected permitted conversation: %',result;end if;
 result:=public.hommio_first_quikr_conversation(k,'dtc',sn_ref,repeat('2',64),'text',qturn,'有没有香草口味？');
 if result->>'state' is distinct from 'observed' then raise exception 'Expected analysis-only receipt: %',result;end if;
 receipt:=(result->>'receiptId')::uuid;
 if receipt is distinct from (public.hommio_first_quikr_conversation(k,'dtc',sn_ref,repeat('2',64),'text',qturn,'有没有香草口味？')->>'receiptId')::uuid then raise exception 'Replay mismatch';end if;
 if public.hommio_first_quikr_final(k,'dtc',sn_ref,qturn,repeat('2',64),'unverified recording')->>'state' is distinct from 'unavailable' then raise exception 'Text receipt accepted as audio';end if;
 perform hi.publish_first_quikr_needs(20);
 if (select payload->>'intent' from hi.interpretation where customer_id=k and receipt_id=receipt) is distinct from 'check_flavor_availability'
 or exists(select from hi.utterance_source where customer_id=k and receipt_id=receipt) then raise exception 'Independent interpretation or use boundary failed';end if;
 -- Read through the brand profile, separate statement time after publishing the interpretation.
 perform set_config('hommio.release_check',jsonb_build_object('k',k,'sc',sc,'sn',sn_ref,'op',op)::text,false);
end $test$;
do $test$
declare v jsonb:=current_setting('hommio.release_check')::jsonb;k bigint:=(v->>'k')::bigint;
 sc uuid:=(v->>'sc')::uuid;sn_ref text:=v->>'sn';op uuid:=(v->>'op')::uuid;stamp timestamptz:=statement_timestamp();
 product_ref uuid; profile jsonb;
begin
 -- Concept-only items can have active catalog records with no priceable market offer.
 insert into public.hommio_product(customer_id,channel,external_id,title,status,tags)
 values(k,'dtc','gid://shopify/Product/91700000000001','Synthetic mango concept','active',array['concept','not-for-sale'])
 returning id into product_ref;
 if hi.refresh_catalog_product(k,'dtc',sc,product_ref)->>'state' is distinct from 'unavailable' then
   raise exception 'Unscoped product projected';end if;
 update public.hommio_product set source_scope_id=sc where id=product_ref;
 if hi.refresh_catalog_product(k,'dtc',sc,product_ref)->>'state' is distinct from 'observed' then
   raise exception 'Scoped catalog product not projected';end if;
 profile:=public.hommio_first_profile(k,sc,'product',product_ref::text,'live',null);
 if profile#>>'{product,availability}' is distinct from 'unknown' or profile#>'{product,offers}' is distinct from '[]'::jsonb then
   raise exception 'Catalog status treated as market availability: %',profile;end if;
 if public.hommio_first_profile(k,gen_random_uuid(),'product',product_ref::text,'live',null) is not null then
   raise exception 'Wrong store returned product';end if;
 if public.hommio_first_profile(k,sc,'card',sn_ref,'live',null)#>>'{conversations,0,need}' is distinct from 'check_flavor_availability' then raise exception 'Brand cannot read current authorized turn';end if;
 insert into hi.control(customer_id,channel,scope_id,placement,feature,mode,revision,limits,approved_by,effective_at)
 values(k,'dtc',sc,'registered_card','p0a','off',2,'{"environment":"live"}',gen_random_uuid(),stamp);
 if public.hommio_p0a_observe(k,sn_ref,sc,'live',null,null,null,null)->>'enabled' is distinct from 'false' or exists(select from hi.p0a_readable_action where action_id=op) then raise exception 'Off did not take effect';end if;
end $test$;
