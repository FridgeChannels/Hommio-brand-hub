-- Backend attestation only. The trusted source has already verified the pair and its independent purpose grant.
create function hi.accept_klaviyo_pair(p_customer bigint,p_shop text,p_account text,p_gid text,p_profile text,
  p_proof uuid,p_authority uuid,p_until timestamptz,p_import boolean)
returns uuid language plpgsql security definer set search_path='' as $$
declare
 prior hi.permission%rowtype; cfg record; sc uuid; account text; person uuid; paired uuid; dest text:='/api/profiles/'||p_profile;
 platform_name text; remote_account text; secret_ref text; connection_key uuid;
begin
 if p_proof is null or p_authority is null or p_until is null or not isfinite(p_until) or p_until<=now()
   or p_gid is null or p_gid !~ '^gid://shopify/Customer/[1-9][0-9]*$'
   or p_profile is null or p_profile !~ '^[A-Za-z0-9_-]{1,128}$'
 then raise exception 'Invalid identity or evidence' using errcode='22023'; end if;
 perform pg_advisory_xact_lock(hashtextextended('klaviyo link:'||p_customer||':'||p_shop,0));
 select k.oauth_token_ref,k.api_revision,k.scopes,s.access_token_ref,s.api_version into cfg
 from public.customer_klaviyo_config k join public.customer_shopify_config s using(customer_id)
 where k.customer_id=p_customer and k.segment_account_id=p_account and k.segment_shop_domain=p_shop
   and k.oauth_token_ref is not null and s.status='active' and s.shop_domain=p_shop
   and regexp_split_to_array(k.scopes,'\s+') @> array['profiles:read','segments:read']
   and k.segment_synced_at>now()-interval '16 minutes' for share of k,s;
 if not found or (not p_import and not exists(select from public.hommio_device_session where customer_id=p_customer and shop_domain=p_shop
   and shopify_customer_id=p_gid and expires_at>now()))
 then raise exception 'Same-store login and active account required' using errcode='22023'; end if;
 select scope_id,account_ref into sc,account from hi.scope where customer_id=p_customer and channel='dtc'
   and provider='shopify' and store_ref=p_shop and scope_kind='store' and state='active';
 if p_import and sc is null then raise exception 'Missing store scope' using errcode='22023';end if;
 if sc is null then
   account:=p_shop;
   insert into hi.scope(customer_id,channel,scope_id,provider,account_ref,store_ref,scope_kind,state)
     values(p_customer,'dtc',gen_random_uuid(),'shopify',account,p_shop,'store','active') returning scope_id into sc;
 end if;
 select person_id into person from hi.external_identity where customer_id=p_customer and channel='dtc' and scope_id=sc
  and provider='shopify' and account_ref=account and id_namespace='customer' and remote_ref_locator=p_gid and revoked_at is null;
 select person_id into paired from hi.external_identity where customer_id=p_customer and channel='dtc' and scope_id=sc
  and provider='klaviyo' and account_ref=p_account and id_namespace='profile' and remote_ref_locator=dest and revoked_at is null;
 if p_import and exists(select from hi.external_identity i where i.customer_id=p_customer and i.scope_id=sc and
    ((i.provider='shopify' and i.remote_ref_locator=p_gid) or (i.provider='klaviyo' and i.account_ref=p_account and i.remote_ref_locator=dest))
    and (i.revoked_at is not null or i.valid_to is not null or i.valid_from>now() or i.available_at>now() or i.verified_at>now()
     or not exists(select from hi.connection c where c.customer_id=p_customer and c.scope_id=sc and c.id=i.connection_id
       and c.valid_from<=now() and c.revoked_at is null and (c.expires_at is null or c.expires_at>now())
       and (i.provider='shopify' or (c.secret_locator=cfg.oauth_token_ref and c.grants_list @> array['profiles:read','segments:read'])))))
 then raise exception 'Review obsolete connection or identity' using errcode='22023';end if;
 if person is not null and not exists(select from hi.subject s where s.customer_id=p_customer and s.scope_id=sc and s.id=person
  and s.revoked_at is null and s.started_at<=now() and (s.expires_at is null or s.expires_at>now()))
 then raise exception 'Review person' using errcode='22023'; end if;
 if paired is not null then
   if person=paired and exists(select from hi.external_identity where customer_id=p_customer and scope_id=sc and person_id=person
      and provider='klaviyo' and account_ref=p_account and proof_ref=p_proof and remote_ref_locator=dest and revoked_at is null) then
     select * into prior from hi.permission where customer_id=p_customer and scope_id=sc and subject_id=person
      and purpose='klaviyo_membership' order by revision desc limit 1 for update;
     if prior.state='allow' and prior.revoked_at is null and prior.effective_at<=now() and prior.available_at<=now() then
       if prior.basis_ref=p_authority and prior.expires_at>now() and (not p_import or p_until=prior.expires_at) then return person;end if;
       if p_import and prior.expires_at<=now() and prior.policy_version='brand-attested-v1' and
          not exists(select from hi.permission where customer_id=p_customer and scope_id=sc and subject_id=person
           and purpose='klaviyo_membership' and basis_ref=p_authority) then
         insert into hi.permission(customer_id,channel,scope_id,subject_id,purpose,policy_version,basis_ref,revision,
           effective_at,available_at,expires_at,state,supersedes)
         values(p_customer,'dtc',sc,person,'klaviyo_membership',prior.policy_version,p_authority,prior.revision+1,
           now(),now(),p_until,'allow',prior.id);
         return person;
       end if;
     end if;
   end if;
   raise exception 'Conflicting identity or authority' using errcode='22023';
 end if;
 if exists(select from hi.external_identity i where i.customer_id=p_customer and i.scope_id=sc and i.revoked_at is not null
      and ((i.provider='shopify' and i.remote_ref_locator=p_gid) or (i.provider='klaviyo' and i.account_ref=p_account and i.remote_ref_locator=dest)))
   then raise exception 'Review revoked evidence' using errcode='22023'; end if;
 if person is not null and (exists(select from hi.permission where customer_id=p_customer and scope_id=sc and subject_id=person
      and purpose='klaviyo_membership') or exists(select from hi.external_identity where customer_id=p_customer and scope_id=sc
       and person_id=person and provider='klaviyo')) then
    raise exception 'Review existing identity and permission' using errcode='22023';
 end if;
 if person is null then
   insert into hi.subject(customer_id,channel,scope_id,kind,opaque_ref,key_version,started_at)
    values(p_customer,'dtc',sc,'person',extensions.gen_random_bytes(32),1,now()) returning id into person;
 end if;
 foreach platform_name in array array['shopify','klaviyo'] loop
   remote_account:=case when platform_name='shopify' then account else p_account end;
   secret_ref:=case when platform_name='shopify' then coalesce(cfg.access_token_ref,'customer-account:'||p_shop) else cfg.oauth_token_ref end;
   if platform_name='shopify' and exists(select from hi.external_identity where customer_id=p_customer and scope_id=sc
     and provider='shopify' and person_id=person and remote_ref_locator=p_gid and revoked_at is null) then continue;end if;
   select id into connection_key from hi.connection where customer_id=p_customer and scope_id=sc and channel='dtc'
    and platform=platform_name and account_ref=remote_account and secret_locator=secret_ref and revoked_at is null
    and valid_from<=now() and (expires_at is null or expires_at>now()) order by generation desc limit 1;
   if connection_key is null then
     insert into hi.connection(customer_id,channel,scope_id,platform,account_ref,secret_locator,generation,api_revision,grants_list,valid_from)
      select p_customer,'dtc',sc,platform_name,remote_account,secret_ref,coalesce(max(generation),0)+1,
       case when platform_name='shopify' then coalesce(cfg.api_version,'customer-account') else cfg.api_revision end,
       case when platform_name='shopify' then '{}'::text[] else array['profiles:read','segments:read'] end,now()
       from hi.connection where customer_id=p_customer and scope_id=sc and channel='dtc' and platform=platform_name and account_ref=remote_account
      returning id into connection_key;
   end if;
   insert into hi.external_identity(customer_id,channel,scope_id,person_id,connection_id,provider,account_ref,id_namespace,key_version,
     key_digest,remote_ref_locator,proof_ref,verified_at,available_at,valid_from,revision)
   values(p_customer,'dtc',sc,person,connection_key,platform_name,remote_account,case when platform_name='shopify' then 'customer' else 'profile' end,
    1,sha256(convert_to(jsonb_build_array(sc,platform_name,remote_account,case when platform_name='shopify' then p_gid else dest end)::text,'UTF8')),case when platform_name='shopify' then p_gid else dest end,p_proof,now(),now(),now(),1);
 end loop;
 insert into hi.permission(customer_id,channel,scope_id,subject_id,purpose,policy_version,basis_ref,revision,effective_at,available_at,expires_at,state)
 values(p_customer,'dtc',sc,person,'klaviyo_membership','brand-attested-v1',p_authority,1,now(),now(),p_until,'allow');
 return person;
end $$;
revoke all on function hi.accept_klaviyo_pair(bigint,text,text,text,text,uuid,uuid,timestamptz,boolean)
 from public,anon,authenticated,service_role;

-- Preserve the original login-bound operator contract and its existing ACL.
create or replace function public.hommio_attest_klaviyo_pair(p_customer bigint,p_shop text,p_account text,p_gid text,p_profile text,
  p_proof uuid,p_authority uuid,p_until timestamptz)
returns uuid language sql security definer set search_path='' as $$
 select hi.accept_klaviyo_pair(p_customer,p_shop,p_account,p_gid,p_profile,p_proof,p_authority,p_until,false)
$$;

create function public.hommio_import_klaviyo_pairs(p_customer bigint,p_shop text,p_account text,p_rows jsonb)
returns integer language plpgsql security definer set search_path='' as $$
declare item jsonb; proof uuid; authority uuid;
begin
 if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows) not between 1 and 100
 then raise exception 'Expected 1-100 verified pairs' using errcode='22023';end if;
 if (select count(distinct v->>'gid') from jsonb_array_elements(p_rows) v)<>jsonb_array_length(p_rows)
 or (select count(distinct v->>'profile') from jsonb_array_elements(p_rows) v)<>jsonb_array_length(p_rows)
 then raise exception 'Duplicate or missing identifier' using errcode='22023';end if;
 for item in select value from jsonb_array_elements(p_rows) loop
  if jsonb_typeof(item)<>'object' or item-array['gid','profile','proof','authority','until']::text[]<>'{}'::jsonb
   or jsonb_typeof(item->'profile') is distinct from 'string'
   or (item->>'until') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}([.][0-9]+)?(Z|[+-][0-9]{2}:[0-9]{2})$'
  then raise exception 'Invalid fields' using errcode='22023';end if;
  proof:=(item->>'proof')::uuid; authority:=(item->>'authority')::uuid;
  if proof=authority then raise exception 'Independent authority required' using errcode='22023';end if;
  perform hi.accept_klaviyo_pair(p_customer,p_shop,p_account,item->>'gid',item->>'profile',proof,authority,(item->>'until')::timestamptz,true);
 end loop;
 return jsonb_array_length(p_rows);
end $$;
revoke all on function public.hommio_import_klaviyo_pairs(bigint,text,text,jsonb) from public,anon,authenticated;
grant execute on function public.hommio_import_klaviyo_pairs(bigint,text,text,jsonb) to service_role;
