-- Both shared workspace list branches and invitation branding use Brand identity.
-- Preserve the account nickname in the open response for older deployed clients.
create or replace function public.hommio_brand_team_legacy(p_actor uuid, p_action text, p_email text, p_membership uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor_id bigint;
  target_id bigint;
begin
  select id into actor_id from public.customer where auth_user_id = p_actor and status = 1;
  if actor_id is null then return null; end if;

  if p_action = 'open' then
    return (select jsonb_build_object('id', c.id, 'nickname', c.nickname, 'avatar_url', c.avatar_url,
                                      'product_line', c.product_line)
      from public.hommio_brand_member m join public.customer c on c.id = m.brand_customer_id
      where m.id = p_membership and m.member_customer_id = actor_id and c.status = 1);
  elsif p_action = 'add' then
    select c.id into target_id from auth.users u join public.customer c on c.auth_user_id = u.id
      where lower(u.email) = lower(trim(p_email)) and u.email_confirmed_at is not null
        and c.status = 1 and c.id <> actor_id;
    if target_id is null then return null; end if;
    insert into public.hommio_brand_member (brand_customer_id, member_customer_id)
      values(actor_id, target_id) on conflict do nothing;
  elsif p_action = 'remove' then
    delete from public.hommio_brand_member where id = p_membership and brand_customer_id = actor_id;
    if not found then return null; end if;
  elsif p_action is distinct from 'list' then
    return null;
  end if;

  return jsonb_build_object(
    'members', coalesce((select jsonb_agg(jsonb_build_object('id',m.id,'email',u.email) order by u.email)
      from public.hommio_brand_member m join public.customer c on c.id = m.member_customer_id
      join auth.users u on u.id = c.auth_user_id where m.brand_customer_id = actor_id), '[]'::jsonb),
    'workspaces', coalesce((select jsonb_agg(jsonb_build_object('id',m.id,'name',public.hommio_brand_display_name(c.id))
      order by public.hommio_brand_display_name(c.id),c.id) from public.hommio_brand_member m join public.customer c on c.id = m.brand_customer_id
      where m.member_customer_id = actor_id and c.status = 1), '[]'::jsonb)
  );
end;
$$;

create or replace function public.hommio_brand_team(p_actor uuid,p_action text,p_email text,p_membership uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  actor public.customer%rowtype;
  result jsonb;
begin
  select c.* into actor from public.customer c where c.auth_user_id=p_actor and c.status in (1,6);
  if not found then return null; end if;
  if p_action='open' then
    return (select jsonb_build_object('id',c.id,'nickname',c.nickname,'avatar_url',c.avatar_url,'product_line',c.product_line)
      from public.hommio_brand_member m join public.customer c on c.id=m.brand_customer_id
      where m.id=p_membership and m.member_customer_id=actor.id and c.status=1);
  end if;
  if actor.status=6 then
    if p_action <> 'list' then return null; end if;
    return jsonb_build_object('sharedOnly',true,'workspaces',coalesce((
      select jsonb_agg(jsonb_build_object('id',m.id,'name',public.hommio_brand_display_name(c.id)) order by c.id)
      from public.hommio_brand_member m join public.customer c on c.id=m.brand_customer_id
      where m.member_customer_id=actor.id and c.status=1),'[]'::jsonb));
  end if;
  if p_action not in ('list','remove') then return null; end if;
  result:=public.hommio_brand_team_legacy(p_actor,p_action,p_email,p_membership);
  return result || jsonb_build_object('invitations',coalesce((
    select jsonb_agg(jsonb_build_object('id',id,'email',email,'status',
        case when expires_at<=now() then 'expired' else 'pending' end) order by created_at desc)
    from public.hommio_brand_invitation where brand_customer_id=actor.id and status='pending'),'[]'::jsonb));
end;
$$;

create or replace function public.hommio_invitation(p_actor uuid,p_action text,p_email text,p_hash text,p_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  inv public.hommio_brand_invitation%rowtype;
  owner_id bigint;
  target_id bigint;
  target_email text;
  membership uuid;
  brand_name text;
  inviter text;
  existing boolean;
begin
  if p_action='recover' then
    return to_jsonb(exists(select 1 from auth.users u join public.customer c on c.auth_user_id=u.id
      where lower(u.email)=p_email and (p_actor is null or u.id=p_actor) and u.email_confirmed_at is not null and u.deleted_at is null
      and (u.banned_until is null or u.banned_until<=now()) and c.status in (1,4,6)
      and not (coalesce(u.raw_app_meta_data,'{}') ? 'hommio_shopify')
      and lower(u.email) not like '%@shopify.hommio.invalid'));
  end if;
  if p_action in ('inspect','accept') then
    select * into inv from public.hommio_brand_invitation
      where token_hash=p_hash and status='pending' and expires_at>clock_timestamp() for update;
    if not found then return null; end if;
    owner_id:=inv.brand_customer_id;
    target_email:=inv.email;
  else
    select id into owner_id from public.customer where auth_user_id=p_actor and status=1;
    if owner_id is null then return null; end if;
    if p_action in ('cancel','failed') then
      update public.hommio_brand_invitation set status='cancelled',token_hash=null
        where id=p_id and brand_customer_id=owner_id and status='pending' and (p_action='cancel' or token_hash=p_hash);
      return case when found then '{"ok":true}'::jsonb end;
    elsif p_action='resend' then
      select * into inv from public.hommio_brand_invitation
        where id=p_id and brand_customer_id=owner_id and status='pending' for update;
      if not found then return null; end if;
      target_email:=inv.email;
    elsif p_action='invite' then
      target_email:=lower(trim(p_email));
    else return null;
    end if;
  end if;
  select public.hommio_brand_display_name(c.id),c.nickname
    into brand_name,inviter from public.customer c
    where c.id=owner_id and c.status=1 and (inv.invited_by is null or c.auth_user_id=inv.invited_by);
  if not found or target_email is null or target_email like '%@shopify.hommio.invalid' then return null; end if;

  select exists(select 1 from auth.users u where lower(u.email)=target_email and u.deleted_at is null) into existing;
  if existing then
    select c.id into target_id from auth.users u join public.customer c on c.auth_user_id=u.id
      where lower(u.email)=target_email and u.email_confirmed_at is not null and u.deleted_at is null
        and (u.banned_until is null or u.banned_until<=now()) and c.status in (1,6) and c.id<>owner_id
        and not (coalesce(u.raw_app_meta_data,'{}') ? 'hommio_shopify')
        and (p_action<>'accept' or u.id=p_actor);
    if target_id is null or exists(select 1 from public.hommio_brand_member
      where brand_customer_id=owner_id and member_customer_id=target_id) then return null; end if;
  end if;
  if p_action='accept' then
    if target_id is null then return null; end if;
    insert into public.hommio_brand_member(brand_customer_id,member_customer_id)
      values(owner_id,target_id) returning id into membership;
    update public.hommio_brand_invitation set status='accepted',accepted_at=now(),token_hash=null where id=inv.id;
    return jsonb_build_object('id',membership);
  elsif p_action='invite' then
    insert into public.hommio_brand_invitation(brand_customer_id,invited_by,email,token_hash)
      values(owner_id,p_actor,target_email,p_hash)
      on conflict(brand_customer_id,email) do update set id=gen_random_uuid(),token_hash=p_hash,invited_by=p_actor,
        created_at=now(),expires_at=now()+interval '24 hours',status='pending',accepted_at=null
        where hommio_brand_invitation.status<>'pending'
      returning * into inv;
    if not found then return null; end if;
  elsif p_action='resend' then
    update public.hommio_brand_invitation set token_hash=p_hash,expires_at=now()+interval '24 hours'
      where id=inv.id;
  end if;
  return jsonb_build_object('id',inv.id,'brand',brand_name,'inviter',inviter,'email',target_email,'existing',existing);
end;
$$;
