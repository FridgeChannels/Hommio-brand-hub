begin;
set local lock_timeout='1s';
set local statement_timeout='8s';
do $$
declare
  brand constant bigint:=9017; sn_test constant text:='DEMO-P0A-QA';
  shop constant text:='hommio-p0a-demo.myshopify.com'; shopper constant text:='gid://shopify/Customer/700021';
  test_hash text:=gen_random_uuid()::text; sc uuid:=gen_random_uuid(); person uuid:=gen_random_uuid();
  shop_connection uuid:=gen_random_uuid(); kl_connection uuid:=gen_random_uuid(); verified uuid:=gen_random_uuid();
  original jsonb; result jsonb;
begin
  if not exists(select from public.hommio_card where customer_id=brand and sn=sn_test)
    or exists(select from public.customer_klaviyo_config where customer_id=brand)
    then raise exception 'Expected isolated demo brand without a Klaviyo connection'; end if;
  insert into public.customer_klaviyo_config(customer_id,oauth_token_ref,segment_account_id,segment_shop_domain,segment_synced_at)
    values(brand,'LOCAL-TEST-TOKEN','local-account',shop,now());
  insert into public.hommio_klaviyo_directory_snapshot(customer_id,token_ref,account_id,shop_domain,synced_at,entries)
    values(brand,'LOCAL-TEST-TOKEN','local-account',shop,now(),'[{"segment_id":"VIP","name":"VIP","is_active":true,"is_processing":false}]');
  insert into public.hommio_device_session(customer_id,sn,token_hash,shop_domain,shopify_customer_id,expires_at)
    values(brand,sn_test,test_hash,shop,shopper,now()+interval '1 hour');
  insert into public.hommio_klaviyo_member_cache(customer_id,token_ref,account_id,shop_domain,shopper,email_hash,profile_id,segments,fetched_at)
    values(brand,'LOCAL-TEST-TOKEN','local-account',shop,shopper,'legacy-only','P700',array['LEGACY'],now()-interval '10 seconds');
  if public.hommio_verified_klaviyo_identity(brand,sn_test,test_hash) is not null then raise exception 'legacy link accepted'; end if;
  insert into hi.scope(customer_id,channel,scope_id,provider,account_ref,store_ref,scope_kind,state)
    values(brand,'dtc',sc,'shopify',shop,shop,'store','active') on conflict do nothing;
  select scope_id into strict sc from hi.scope where customer_id=brand and channel='dtc' and store_ref=shop
    and scope_kind='store' and provider='shopify' and state='active';
  insert into hi.subject(customer_id,channel,scope_id,id,kind,opaque_ref,key_version,started_at)
    values(brand,'dtc',sc,person,'person',decode('aa','hex'),1,now());
  insert into hi.connection(customer_id,channel,scope_id,id,platform,account_ref,secret_locator,generation,api_revision,grants_list,valid_from)
    values(brand,'dtc',sc,shop_connection,'shopify',shop,'LOCAL-SHOP',
      (select coalesce(max(generation),0)+1 from hi.connection where customer_id=brand and channel='dtc'
        and scope_id=sc and platform='shopify' and account_ref=shop),'local','{}',now()),
          (brand,'dtc',sc,kl_connection,'klaviyo','local-account','LOCAL-TEST-TOKEN',1,'local',array['profiles:read','segments:read'],now());
  insert into hi.external_identity(customer_id,channel,scope_id,person_id,connection_id,provider,account_ref,id_namespace,key_version,
    key_digest,remote_ref_locator,proof_ref,verified_at,available_at,valid_from,revision)
    values(brand,'dtc',sc,person,shop_connection,'shopify',shop,'customer',1,decode('11','hex'),shopper,gen_random_uuid(),now(),now(),now(),1),
          (brand,'dtc',sc,person,kl_connection,'klaviyo','local-account','profile',1,decode('12','hex'),'/api/profiles/P700',verified,now(),now(),now(),1);
  if public.hommio_verified_klaviyo_identity(brand,sn_test,test_hash) is not null then raise exception 'no purpose'; end if;
  insert into hi.permission(customer_id,channel,scope_id,subject_id,purpose,policy_version,basis_ref,revision,effective_at,available_at,expires_at,state)
    values(brand,'dtc',sc,person,'klaviyo_membership','qa',gen_random_uuid(),1,now(),now(),now()+interval '1 hour','allow');
  original:=public.hommio_verified_klaviyo_identity(brand,sn_test,test_hash);
  if original->>'profileId' is distinct from 'P700' or original->>'segments' is not null then raise exception 'wrong identity or legacy cache reused'; end if;
  if public.hommio_save_verified_klaviyo_membership(brand,sn_test,test_hash,'[]','P700',array['VIP'],now())
    then raise exception 'wrong proof accepted'; end if;
  if not public.hommio_save_verified_klaviyo_membership(brand,sn_test,test_hash,original->'basis','P700','{}',now())
    then raise exception 'empty set not recorded'; end if;
  result:=public.hommio_verified_klaviyo_identity(brand,sn_test,test_hash);
  if result->'segments' is distinct from '[]'::jsonb then raise exception 'expected confirmed empty'; end if;
  if not public.hommio_save_verified_klaviyo_membership(brand,sn_test,test_hash,original->'basis','P700',array['VIP'],now()) then
    raise exception 'positive confirmation not saved'; end if;
  set local role service_role;
  if not exists(select from public.hommio_banner_personal_facts(brand,'dtc') f where f.sn=sn_test and f.tags->'klaviyo_segment'='["VIP"]'::jsonb)
    then raise exception 'brand cannot read verified VIP'; end if;
  reset role;
  insert into public.hommio_device_session(customer_id,sn,token_hash,shop_domain,shopify_customer_id,expires_at)
    values(brand,sn_test,test_hash||'2',shop,'gid://shopify/Customer/900001',now()+interval '1 hour');
  if exists(select from public.hommio_banner_personal_facts(brand,'dtc') f where f.sn=sn_test and f.tags ? 'klaviyo_segment')
    then raise exception 'shared card merged two active shoppers'; end if;
  delete from public.hommio_device_session where token_hash=test_hash||'2';
  if public.hommio_verified_klaviyo_identity(brand+1,sn_test,test_hash) is not null
    or public.hommio_verified_klaviyo_identity(brand,'DEMO-P0A-TRY',test_hash) is not null then raise exception 'scope mismatch'; end if;
  update public.hommio_device_session set shopify_customer_id='gid://shopify/Customer/700022' where token_hash=test_hash;
  if public.hommio_verified_klaviyo_identity(brand,sn_test,test_hash) is not null or
    public.hommio_save_verified_klaviyo_membership(brand,sn_test,test_hash,original->'basis','P700',array['VIP'],now())
    then raise exception 'person changed during sync'; end if;
  update public.hommio_device_session set shopify_customer_id=shopper where token_hash=test_hash;
  update hi.external_identity set revoked_at=now() where proof_ref=verified;
  if public.hommio_verified_klaviyo_identity(brand,sn_test,test_hash) is not null then raise exception 'revoked proof reused'; end if;
  if exists(select from public.hommio_banner_personal_facts(brand,'dtc') f where f.sn=sn_test and f.tags ? 'klaviyo_segment')
    then raise exception 'brand retained revoked proof'; end if;
  if has_function_privilege('anon','public.hommio_verified_klaviyo_identity(bigint,text,text)','execute')
    or has_function_privilege('authenticated','public.hommio_verified_klaviyo_identity(bigint,text,text)','execute')
    or not has_function_privilege('service_role','public.hommio_verified_klaviyo_identity(bigint,text,text)','execute')
    then raise exception 'wrong RPC grants'; end if;
  raise notice 'PASS: legacy only, purpose missing, scoped ID pair, wrong proof, confirmed empty, service role VIP readback, shared-card conflict, brand/card fencing, session replacement, revoked proof, RPC roles';
end $$;
rollback;
