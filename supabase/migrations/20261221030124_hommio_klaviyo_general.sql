alter table public.hommio_klaviyo_member_cache alter column email_hash drop not null;
alter table public.hommio_klaviyo_member_cache add column if not exists identity_basis jsonb;
do $$ begin
if not exists (select from pg_constraint where conrelid='public.hommio_klaviyo_member_cache'::regclass and conname='hommio_member_basis_check') then
alter table public.hommio_klaviyo_member_cache add constraint hommio_member_basis_check
  check ((identity_basis is null and email_hash is not null) or
         (jsonb_typeof(identity_basis)='array' and identity_basis is not null and email_hash is null));

end if; end $$;
create index if not exists external_identity_customer_locator on hi.external_identity(customer_id,channel,scope_id,remote_ref_locator)
  where provider='shopify' and id_namespace='customer' and revoked_at is null;

create or replace function public.hommio_verified_klaviyo_identity(p_customer bigint,p_sn text,p_hash text)
returns jsonb language sql stable security definer set search_path='' as $$
  with session_scope as (
    select s.shop_domain, s.shopify_customer_id, s.expires_at as session_until,
      k.oauth_token_ref, k.segment_account_id, k.segment_synced_at, scope.scope_id, scope.account_ref as shop_account
    from public.hommio_device_session s
    join public.customer_shopify_config shop on (shop.customer_id,shop.shop_domain)=(s.customer_id,s.shop_domain) and shop.status='active'
    join public.customer_klaviyo_config k on (k.customer_id,k.segment_shop_domain)=(s.customer_id,s.shop_domain)
    join hi.scope scope on scope.customer_id=s.customer_id and scope.channel='dtc' and scope.scope_kind='store'
      and scope.provider='shopify' and scope.store_ref=s.shop_domain and scope.state='active'
    where (s.customer_id,s.sn,s.token_hash)=(p_customer,p_sn,p_hash) and s.expires_at>now()
      and s.shopify_customer_id ~ '^gid://shopify/Customer/[1-9][0-9]*$'
      and k.segment_synced_at>now()-interval '16 minutes'
      and k.oauth_token_ref is not null
  ), identities as not materialized (
    select i.*, c.secret_locator, c.expires_at as connection_until, c.grants_list
    from hi.external_identity i join hi.connection c on
      (c.customer_id,c.channel,c.scope_id,c.id,c.platform,c.account_ref)=(i.customer_id,i.channel,i.scope_id,i.connection_id,i.provider,i.account_ref)
    where i.customer_id=p_customer and i.channel='dtc' and i.available_at<=now() and i.verified_at<=now()
      and i.valid_from<=now() and (i.valid_to is null or i.valid_to>now()) and i.revoked_at is null
      and c.revoked_at is null and c.valid_from<=now() and (c.expires_at is null or c.expires_at>now())
  ), pairs as (
    select s.*, k.remote_ref_locator as profile_locator, k.person_id,
      jsonb_build_array(a.id,a.proof_ref,a.revision,k.id,k.proof_ref,k.revision,a.connection_id,k.connection_id) as identity_keys,
      least(s.session_until,s.segment_synced_at+interval '16 minutes',a.valid_to,k.valid_to,a.connection_until,k.connection_until,
            person.expires_at) as valid_until
    from session_scope s join identities a on a.scope_id=s.scope_id and a.provider='shopify' and a.id_namespace='customer'
      and a.account_ref=s.shop_account and a.remote_ref_locator=s.shopify_customer_id
    join hi.subject person on (person.customer_id,person.channel,person.scope_id,person.id)=(a.customer_id,a.channel,a.scope_id,a.person_id)
      and person.kind='person' and person.started_at<=now() and person.revoked_at is null and (person.expires_at is null or person.expires_at>now())
    join identities k on k.scope_id=a.scope_id and k.person_id=a.person_id and k.provider='klaviyo' and k.id_namespace='profile'
      and k.account_ref=s.segment_account_id and k.secret_locator=s.oauth_token_ref
      and k.grants_list @> array['segments:read','profiles:read'] and k.remote_ref_locator ~ '^/api/profiles/[A-Za-z0-9_-]{1,128}$'
    where not exists(select from identities other where other.scope_id=s.scope_id and other.provider='shopify'
      and other.account_ref=s.shop_account and other.id_namespace='customer' and other.remote_ref_locator=s.shopify_customer_id and other.id<>a.id)
      and not exists(select from identities other where other.scope_id=s.scope_id and other.provider='klaviyo'
        and other.account_ref=k.account_ref and other.id_namespace='profile' and other.remote_ref_locator=k.remote_ref_locator and other.id<>k.id)
  ), allowed as (
    select p.*, p.identity_keys || jsonb_build_array(auth.id,auth.revision) as basis,
      least(p.valid_until,auth.expires_at) as deadline, substr(p.profile_locator,length('/api/profiles/')+1) as profile_id
    from pairs p join lateral (
      select perm.* from hi.permission perm where perm.customer_id=p_customer and perm.channel='dtc' and perm.scope_id=p.scope_id
        and perm.subject_id=p.person_id and perm.purpose='klaviyo_membership' and perm.effective_at<=now() and perm.available_at<=now()
      order by perm.revision desc limit 1
    ) auth on auth.state='allow' and auth.revoked_at is null and auth.expires_at>now()
    where (select count(*) from pairs)=1 and (select count(*) from session_scope)=1
  )
  select jsonb_build_object('tokenRef',a.oauth_token_ref,'account',a.segment_account_id,'shop',a.shop_domain,
    'shopper',a.shopify_customer_id,'profileId',a.profile_id,'basis',a.basis,'started',statement_timestamp(),
    'segments',m.segments,'expiresAt',case when m.fetched_at is not null then
      floor(extract(epoch from least(a.deadline,m.fetched_at+interval '5 minutes'))*1000)::bigint end)
  from allowed a left join public.hommio_klaviyo_member_cache m on (m.customer_id,m.token_ref,m.account_id,m.shop_domain,m.shopper)=
    (p_customer,a.oauth_token_ref,a.segment_account_id,a.shop_domain,a.shopify_customer_id)
    and m.identity_basis=a.basis and m.profile_id=a.profile_id and m.fetched_at>now()-interval '5 minutes'
$$;

create or replace function public.hommio_save_verified_klaviyo_membership(p_customer bigint,p_sn text,p_hash text,
  p_basis jsonb,p_profile text,p_segments text[],p_started timestamptz)
returns boolean language plpgsql security definer set search_path='' as $$
declare ident jsonb;
begin
  ident:=public.hommio_verified_klaviyo_identity(p_customer,p_sn,p_hash);
  if ident is null or ident->'basis' is distinct from p_basis or ident->>'profileId' is distinct from p_profile
    or p_segments is null or p_started is null or p_started>clock_timestamp() or p_started<now()-interval '5 minutes' then return false; end if;
  insert into public.hommio_klaviyo_member_cache as m(customer_id,token_ref,account_id,shop_domain,shopper,
    profile_id,segments,identity_basis,fetched_at)
    values(p_customer,ident->>'tokenRef',ident->>'account',ident->>'shop',ident->>'shopper',p_profile,p_segments,p_basis,p_started)
  on conflict(customer_id,token_ref,account_id,shop_domain,shopper) do update set profile_id=excluded.profile_id,
    segments=excluded.segments,identity_basis=excluded.identity_basis,email_hash=null,fetched_at=excluded.fetched_at
    where m.fetched_at<=excluded.fetched_at;
  return found;
end $$;
revoke all on function public.hommio_verified_klaviyo_identity(bigint,text,text),
 public.hommio_save_verified_klaviyo_membership(bigint,text,text,jsonb,text,text[],timestamptz) from public,anon,authenticated;
grant execute on function public.hommio_verified_klaviyo_identity(bigint,text,text),
 public.hommio_save_verified_klaviyo_membership(bigint,text,text,jsonb,text,text[],timestamptz) to service_role;


-- Leaving the legacy card restriction intact is essential. New sources are scoped by store and Klaviyo account.
alter table public.hommio_klaviyo_banner_source alter column test_sn drop not null;
create or replace function public.hommio_import_klaviyo_banner(p_customer bigint, p_source jsonb)
returns jsonb language plpgsql set search_path='' as $$
declare saved jsonb; existing uuid; group_id uuid:=gen_random_uuid(); group_rules jsonb; experience jsonb;
begin
  perform pg_advisory_xact_lock(hashtextextended('klaviyo banner:'||p_customer||':'||(p_source->>'campaignId'),0));
  if (p_source->>'sn' is not null and not exists(select from public.hommio_sn_registered c where c.customer_id=p_customer and c.channel='dtc' and c.sn=p_source->>'sn'))
    or not exists(select from public.customer_klaviyo_config k join public.customer_shopify_config s using(customer_id)
      where k.customer_id=p_customer and k.segment_account_id=p_source->>'account' and k.segment_shop_domain=p_source->>'shop'
      and k.oauth_token_ref is not null and s.status='active' and lower(s.shop_domain)=lower(k.segment_shop_domain))
    then raise exception 'Verify the store, connection and card scope.' using errcode='22023'; end if;
  select campaign_id into existing from public.hommio_klaviyo_banner_source where customer_id=p_customer and channel='dtc'
    and shop_domain=p_source->>'shop' and account_id=p_source->>'account' and source_campaign_id=p_source->>'campaignId';
  if found then return jsonb_build_object('id',existing,'created',false); end if;
  if jsonb_typeof(p_source->'included') is distinct from 'array' or jsonb_array_length(p_source->'included')=0
    or jsonb_typeof(p_source->'excluded') is distinct from 'array' then raise exception 'Incomplete source audience.' using errcode='22023'; end if;
  if exists(select from jsonb_array_elements_text((p_source->'included')||(p_source->'excluded')) ids(id)
    where not exists(select from public.hommio_klaviyo_audience_catalog(p_customer) c where c.segment_id=ids.id and c.is_active and not c.is_processing and c.synced_at>now()-interval '16 minutes'))
    then raise exception 'Only current Klaviyo segments are supported.' using errcode='22023'; end if;
  experience:=jsonb_build_object('destinationType','activity','url',p_source->>'url','title',p_source->>'title','detail',p_source->>'detail');
  group_rules:=jsonb_build_object('id',group_id,'type','custom','cardScope','all','batchIds','[]'::jsonb,
    'name',left(p_source->>'name',85)||' · '||left(group_id::text,8),'pilotSn',p_source->>'sn',
    'filters',jsonb_build_array(jsonb_build_array(jsonb_build_object('filter','klaviyo_segment','operator','any','values',p_source->'included'))),
    'exclusions',case when jsonb_array_length(p_source->'excluded')>0 then jsonb_build_array(jsonb_build_array(
      jsonb_build_object('filter','klaviyo_segment','operator','any','values',p_source->'excluded'))) else '[]'::jsonb end,
    'experience',experience);
  if p_source->>'sn' is null then group_rules:=group_rules-'pilotSn'; end if;
  saved:=public.hommio_change_sn_campaign(p_customer,'dtc','draft',null,null,jsonb_build_object(
    'creationKey',gen_random_uuid(),'name',p_source->>'name','priority',3,'description',p_source->>'detail',
    'startsAt',now(),'endsAt',now()+interval '7 days','audienceMode','groups','audienceVersion','sn-v1',
    'audience','[]'::jsonb,'audienceGroups',jsonb_build_array(group_rules),'banner',
    experience||jsonb_build_object('ctaLabel',p_source->>'ctaLabel','alt',p_source->>'title','imageUrl','')));
  insert into public.hommio_klaviyo_banner_source values((saved->>'id')::uuid,p_customer,'dtc',p_source->>'shop',
    p_source->>'account',p_source->>'campaignId',p_source->>'sn',p_source||jsonb_build_object('requiredGroup',group_rules-'experience'-'name'));
  return saved||'{"created":true}'::jsonb;
end $$;
revoke all on function public.hommio_import_klaviyo_banner(bigint,jsonb) from public,anon,authenticated;
grant execute on function public.hommio_import_klaviyo_banner(bigint,jsonb) to service_role;


create or replace function public.hommio_sn_group_match(p_facts jsonb,p_group jsonb,p_box uuid) returns boolean
language sql stable set search_path='' as $$
  with ctx as (select nullif(current_setting('hommio.audience_context',true),'')::jsonb value)
  select public.hommio_sn_group_match_before_klaviyo_pilot(p_facts,p_group,p_box)
    and (not (p_group ? 'pilotSn') or coalesce(p_group->>'pilotSn'=ctx.value->>'sn',false))
    and not exists (
      select from public.hommio_klaviyo_banner_source src
      where src.source_snapshot#>>'{requiredGroup,id}'=p_group->>'id'
        and not exists (
          select from public.customer_klaviyo_config k join public.customer_shopify_config s using(customer_id)
          join public.hommio_sn_registered r using(customer_id)
          where k.customer_id=src.customer_id and r.sn=ctx.value->>'sn' and r.channel='dtc'
            and (ctx.value->>'owner' is null or ctx.value->>'owner'=src.customer_id::text)
            and k.oauth_token_ref is not null and k.segment_account_id=src.account_id
            and k.segment_shop_domain=src.shop_domain and s.status='active' and lower(s.shop_domain)=lower(src.shop_domain)
        )
    ) from ctx
$$;
create index if not exists hommio_banner_source_group on public.hommio_klaviyo_banner_source ((source_snapshot#>>'{requiredGroup,id}'));
create or replace function public.hommio_require_imported_banner_audience() returns trigger language plpgsql set search_path='' as $$
declare required jsonb; groups jsonb;
begin
  select s.source_snapshot->'requiredGroup',c.sn_groups into required,groups
    from public.hommio_klaviyo_banner_source s join public.hommio_campaign c on c.id=s.campaign_id
    where c.id=new.id and c.status='published';
  if found and (jsonb_typeof(groups) is distinct from 'array' or jsonb_array_length(groups)<>1
    or ((groups->0)-array['name','experience','sourceAudience']) is distinct from required)
    then raise exception 'Keep the imported campaign audience and card scope when publishing.' using errcode='22023'; end if;
  return null;
end $$;
create or replace function public.hommio_klaviyo_banner_results(p_customer bigint,p_env text)
returns table(source_id text,banner_id uuid,version_id uuid,created_at timestamptz,impressions bigint,clicks bigint)
language sql stable security definer set search_path='' as $$
 select s.source_campaign_id,s.campaign_id,v.id,v.created_at,count(distinct f.action_id) filter(where f.event_name='banner_visible'),
 count(distinct f.action_id) filter(where f.event_name='banner_click')
 from public.hommio_klaviyo_banner_source s join public.hommio_klaviyo_banner_version v on v.campaign_id=s.campaign_id
 left join (select a.*,sub.sn from hi.p0a_readable_action a join hi.subject sub
   on (sub.customer_id,sub.channel,sub.scope_id,sub.id)=(a.customer_id,a.channel,a.scope_id,a.primary_subject)
   where a.customer_id=p_customer and a.channel='dtc' and a.environment=p_env and a.event_name in ('banner_visible','banner_click')) f
 on (s.test_sn is null or f.sn=s.test_sn) and f.properties->>'campaign'=s.campaign_id::text and f.properties->>'ref'=v.id::text
 where s.customer_id=p_customer and s.channel='dtc'
 group by s.source_campaign_id,s.campaign_id,v.id,v.created_at order by v.created_at desc
$$;
revoke all on function public.hommio_klaviyo_banner_results(bigint,text) from public,anon,authenticated;
grant execute on function public.hommio_klaviyo_banner_results(bigint,text) to service_role;
create or replace function public.hommio_verified_banner_personal_facts(p_customer bigint,p_channel text)
returns table(sn text,tags jsonb) language sql stable set search_path='' as $$
  with sessions as (
    select s.sn, s.token_hash, lower(s.shop_domain) as shop, s.shopify_customer_id as shopper
    from public.hommio_device_session s
    join public.customer_shopify_config cfg on cfg.customer_id=s.customer_id and cfg.status='active'
      and lower(cfg.shop_domain)=lower(s.shop_domain)
    where p_channel='dtc' and s.customer_id=p_customer and s.expires_at>now()
      and nullif(s.shopify_customer_id,'') is not null
  ), shoppers as (
    select s.sn, min(s.shop) as shop, min(s.shopper) as shopper, min(s.token_hash) as token_hash
    from sessions s group by s.sn having count(distinct (s.shop,s.shopper))=1
  ), available as materialized (
    select * from public.hommio_personal_options(p_customer, p_channel)
  ), tiers as (
    select distinct s.sn, jsonb_build_array(o.tier_id) as value
    from shoppers s join public.hommio_toki_tier_observation o
      on (o.customer_id, o.shop_domain, o.shopper) = (p_customer, s.shop, s.shopper)
    join public.hommio_integration i on (i.customer_id, i.provider, i.toki_shop_domain) = (p_customer, 'toki', s.shop)
      and i.status = 'ready' and not coalesce(i.toki_reauthorization_required, false)
      and i.checked_at is not distinct from o.connection_checked_at
    join available a on (a.key, a.id) = ('toki_tier', o.tier_id)
    where o.observed_at > now() - interval '1 day'
  ), cached as materialized (
    select distinct s.sn, s.token_hash
    from shoppers s join public.hommio_klaviyo_member_cache m
      on (m.customer_id,m.shop_domain,m.shopper)=(p_customer,s.shop,s.shopper)
      and m.identity_basis is not null and m.fetched_at>now()-interval '5 minutes'
  ), confirmed as materialized (
    select c.sn, public.hommio_verified_klaviyo_identity(p_customer,c.sn,c.token_hash)->'segments' as members
    from cached c
  ), segments as (
    select c.sn, jsonb_agg(distinct a.id order by a.id) as value
    from confirmed c join available a on a.key='klaviyo_segment' and c.members ? a.id group by c.sn
  )
  select coalesce(t.sn,k.sn),jsonb_strip_nulls(jsonb_build_object('toki_tier',t.value,'klaviyo_segment',k.value))
  from tiers t full join segments k using(sn)
$$;

-- Trusted integration only. Caller verifies provider evidence and purpose authorization separately.
-- No consumer route, identifier guessing, grant extension, or automatic replacement on conflict.
create function public.hommio_attest_klaviyo_pair(p_customer bigint,p_shop text,p_account text,p_gid text,p_profile text,
  p_proof uuid,p_authority uuid,p_until timestamptz)
returns uuid language plpgsql security definer set search_path='' as $$
declare
 cfg record; sc uuid; account text; person uuid; paired uuid; dest text:='/api/profiles/'||p_profile;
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
 if not found or not exists(select from public.hommio_device_session where customer_id=p_customer and shop_domain=p_shop
   and shopify_customer_id=p_gid and expires_at>now())
 then raise exception 'Same-store login and active account required' using errcode='22023'; end if;
 select scope_id,account_ref into sc,account from hi.scope where customer_id=p_customer and channel='dtc'
   and provider='shopify' and store_ref=p_shop and scope_kind='store' and state='active';
 if sc is null then
   account:=p_shop;
   insert into hi.scope(customer_id,channel,scope_id,provider,account_ref,store_ref,scope_kind,state)
     values(p_customer,'dtc',gen_random_uuid(),'shopify',account,p_shop,'store','active') returning scope_id into sc;
 end if;
 select person_id into person from hi.external_identity where customer_id=p_customer and channel='dtc' and scope_id=sc
  and provider='shopify' and account_ref=account and id_namespace='customer' and remote_ref_locator=p_gid and revoked_at is null;
 select person_id into paired from hi.external_identity where customer_id=p_customer and channel='dtc' and scope_id=sc
  and provider='klaviyo' and account_ref=p_account and id_namespace='profile' and remote_ref_locator=dest and revoked_at is null;
 if paired is not null then
   if person=paired and exists(select from hi.external_identity where customer_id=p_customer and scope_id=sc and person_id=person
      and provider='klaviyo' and proof_ref=p_proof and remote_ref_locator=dest and revoked_at is null)
     and exists(select from hi.permission where customer_id=p_customer and scope_id=sc and subject_id=person
      and purpose='klaviyo_membership' and basis_ref=p_authority and state='allow' and expires_at>now() and revoked_at is null)
   then return person; end if;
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
revoke all on function public.hommio_attest_klaviyo_pair(bigint,text,text,text,text,uuid,uuid,timestamptz) from public,anon,authenticated;
grant execute on function public.hommio_attest_klaviyo_pair(bigint,text,text,text,text,uuid,uuid,timestamptz) to service_role;
