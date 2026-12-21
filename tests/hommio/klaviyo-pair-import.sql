-- Run after klaviyo-verified-link.sql inside the same rollback transaction.
do $$
declare
 shop text; gid text:='gid://shopify/Customer/846888900'; h text:=gen_random_uuid()::text;
 a uuid:=gen_random_uuid(); b uuid:=gen_random_uuid(); item jsonb; bad jsonb; person uuid;
begin
 select segment_shop_domain into strict shop from public.customer_klaviyo_config where customer_id=1;
 item:=jsonb_build_object('gid',gid,'profile','Pre100','proof',a,'authority',b,'until',now()+interval '2 days');
 if has_function_privilege('authenticated','public.hommio_import_klaviyo_pairs(bigint,text,text,jsonb)','execute')
  or has_function_privilege('anon','public.hommio_import_klaviyo_pairs(bigint,text,text,jsonb)','execute')
 then raise exception 'unexpected grant'; end if;
 begin
  perform public.hommio_attest_klaviyo_pair(1,shop,'pilot-test',gid,'Pre100',a,b,now()+interval '2 days');
  raise exception 'legacy route bypassed login'; exception when invalid_parameter_value then null; end;
 begin
  perform public.hommio_import_klaviyo_pairs(1,shop,'other',jsonb_build_array(item));
  raise exception 'wrong account'; exception when invalid_parameter_value then null; end;
 foreach bad in array array[item||jsonb_build_object('gid','gid://shopify/Customer/986','profile','P98','email','no'),
  item||jsonb_build_object('gid','gid://shopify/Customer/986','profile','P98','authority',a),
  item||'{"email":"no"}'::jsonb,item||'{"profile":"Other"}'::jsonb,
  item||'{"gid":"gid://shopify/Customer/980"}'::jsonb,item||jsonb_build_object('authority',a)]
 loop
  begin
   perform public.hommio_import_klaviyo_pairs(1,shop,'pilot-test',jsonb_build_array(item,bad));
   raise exception 'invalid batch'; exception when invalid_parameter_value then null; end;
 end loop;
 if exists(select from hi.external_identity where proof_ref=a) then raise exception 'partial write';end if;
 for i in 1..2 loop
  if public.hommio_import_klaviyo_pairs(1,shop,'pilot-test',jsonb_build_array(item)) is distinct from 1 then raise exception 'batch rejected';end if;
 end loop;
 if public.hommio_verified_klaviyo_identity(1,'SHARED-LOCAL',h) is not null then raise exception 'guest';end if;
 insert into public.hommio_device_session(customer_id,sn,token_hash,shop_domain,shopify_customer_id,expires_at)
 values(1,'SHARED-LOCAL',h,shop,gid,now()+interval '1 hour');
 if public.hommio_verified_klaviyo_identity(1,'SHARED-LOCAL',h)->>'profileId' is distinct from 'Pre100' then raise exception 'not resolved';end if;
 select person_id into strict person from hi.external_identity where proof_ref=a and provider='klaviyo';
 begin
  update public.customer_klaviyo_config set oauth_token_ref='changed-account-credential' where customer_id=1;
  perform public.hommio_import_klaviyo_pairs(1,shop,'pilot-test',jsonb_build_array(item));
  raise exception 'credential rotated';exception when invalid_parameter_value then null;end;
 begin
  perform public.hommio_import_klaviyo_pairs(1,shop,'pilot-test',jsonb_build_array(item||jsonb_build_object('until',now()+interval '10 days')));
  raise exception 'changed deadline';exception when invalid_parameter_value then null;end;
 update hi.permission set effective_at=now()-interval '3 days',expires_at=now()-interval '1 day' where subject_id=person;
 if public.hommio_verified_klaviyo_identity(1,'SHARED-LOCAL',h) is not null then raise exception 'expired';end if;
 begin
  perform public.hommio_import_klaviyo_pairs(1,shop,'pilot-test',jsonb_build_array(item));
  raise exception 'replay extended grant';exception when invalid_parameter_value then null;end;
 item:=item||jsonb_build_object('authority',gen_random_uuid());
 perform public.hommio_import_klaviyo_pairs(1,shop,'pilot-test',jsonb_build_array(item));
 if (select count(*) from hi.permission where subject_id=person)<>2 or
  public.hommio_verified_klaviyo_identity(1,'SHARED-LOCAL',h)->>'profileId' is distinct from 'Pre100' then raise exception 'renewal';end if;
 update hi.permission set revoked_at=now() where subject_id=person and revision=2;
 begin
  perform public.hommio_import_klaviyo_pairs(1,shop,'pilot-test',jsonb_build_array(item||jsonb_build_object('authority',gen_random_uuid())));
  raise exception 'revival';exception when invalid_parameter_value then null;end;
end $$;
