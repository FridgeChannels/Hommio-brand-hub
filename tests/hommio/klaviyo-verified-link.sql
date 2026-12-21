-- Service-side attestation. The operator has already verified the store's own pair and purpose evidence.
do $$
declare shop text; sid text:='gid://shopify/Customer/846888899'; h text:=gen_random_uuid()::text;
 proof uuid:=gen_random_uuid(); p uuid; identity jsonb;
begin
 update public.customer_klaviyo_config set scopes='accounts:read profiles:read segments:read',segment_account_id='pilot-test',segment_synced_at=now() where customer_id=1 returning segment_shop_domain into shop;
 insert into public.hommio_device_session(customer_id,sn,token_hash,shop_domain,shopify_customer_id,expires_at)
 values(1,'SHARED-LOCAL',h,shop,sid,now()+interval '1 hour');
 if has_function_privilege('authenticated','public.hommio_attest_klaviyo_pair(bigint,text,text,text,text,uuid,uuid,timestamptz)','execute') then raise exception 'Public access';end if;
 begin
 perform public.hommio_attest_klaviyo_pair(1,shop,'wrong',sid,'P99',proof,proof,now()+interval '1 day');
 raise exception 'Wrong account';exception when invalid_parameter_value then null;end;
 p:=public.hommio_attest_klaviyo_pair(1,shop,'pilot-test',sid,'P99',proof,proof,now()+interval '1 day');
 if p is null or public.hommio_attest_klaviyo_pair(1,shop,'pilot-test',sid,'P99',proof,proof,now()+interval '1 day') is distinct from p then raise exception 'Duplicate';end if;
 identity:=public.hommio_verified_klaviyo_identity(1,'SHARED-LOCAL',h);
 if identity->>'profileId' is distinct from 'P99' then raise exception 'No verified identity';end if;
 begin
 perform public.hommio_attest_klaviyo_pair(1,shop,'pilot-test',sid,'Other',proof,proof,now()+interval '1 day');
 raise exception 'Changed mapping';exception when invalid_parameter_value then null;end;
 update hi.permission set revoked_at=now() where subject_id=p and purpose='klaviyo_membership';
 if public.hommio_verified_klaviyo_identity(1,'SHARED-LOCAL',h) is not null then raise exception 'Revoked';end if;
end $$;
