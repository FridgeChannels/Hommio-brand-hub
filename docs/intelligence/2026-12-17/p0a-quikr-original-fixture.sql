-- Only the previously designated synthetic engineering card is opted into archive tests.
begin;
do $$
declare shop constant text:='hommio-p0a-demo.myshopify.com'; sc uuid; card_id uuid;
begin
 if not exists(select from public.customer_shopify_config where customer_id=9017 and shop_domain=shop and access_token_ref='local-fixture-only')
 then raise exception 'requires isolated demo shop'; end if;
 insert into hi.scope(customer_id,channel,provider,account_ref,store_ref,scope_kind,state)
 values(9017,'dtc','shopify',shop,shop,'store','active') on conflict do nothing;
 select scope_id into strict sc from hi.scope where customer_id=9017 and channel='dtc' and provider='shopify' and store_ref=shop and scope_kind='store' and state='active';
 insert into hi.subject(customer_id,channel,scope_id,kind,sn,opaque_ref,key_version,started_at)
 values(9017,'dtc',sc,'card','DEMO-P0A-QA',extensions.gen_random_bytes(32),1,now()) on conflict do nothing;
 select id into strict card_id from hi.subject where customer_id=9017 and channel='dtc' and scope_id=sc and kind='card' and sn='DEMO-P0A-QA' and revoked_at is null;
 insert into hi.permission(customer_id,channel,scope_id,subject_id,purpose,policy_version,basis_ref,revision,effective_at,available_at,expires_at,state)
 values(9017,'dtc',sc,card_id,'archive','local-quikr-demo-v1',gen_random_uuid(),1,now(),now(),now()+interval '12 months','allow') on conflict do nothing;
 if not exists(select from vault.secrets where name='quikr-demo-9017-v1') then
   perform vault.create_secret(encode(extensions.gen_random_bytes(32),'hex'),'quikr-demo-9017-v1');
 end if;
 insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
 values('quikr-originals-local','quikr-originals-local',false,1048576,array['audio/webm','audio/mp4','audio/ogg']) on conflict do nothing;
 if not exists(select from storage.buckets where id='quikr-originals-local' and not public) then raise exception 'requires private bucket'; end if;
end $$;
commit;
