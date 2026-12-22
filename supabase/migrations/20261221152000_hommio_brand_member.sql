-- The original customer remains the only Admin. Every grant is a Member.
create table public.hommio_brand_member (
  id uuid primary key default gen_random_uuid(),
  brand_customer_id bigint not null references public.customer(id) on delete cascade,
  member_customer_id bigint not null references public.customer(id) on delete cascade,
  unique (brand_customer_id, member_customer_id),
  check (brand_customer_id <> member_customer_id)
);
create index hommio_brand_member_account on public.hommio_brand_member(member_customer_id);
alter table public.hommio_brand_member enable row level security;
revoke all on public.hommio_brand_member from public, anon, authenticated;
grant select, insert, delete on public.hommio_brand_member to service_role;

create function public.hommio_brand_team(p_actor uuid, p_action text, p_email text, p_membership uuid)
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
    'workspaces', coalesce((select jsonb_agg(jsonb_build_object('id',m.id,'name',coalesce(nullif(c.nickname,''),'Brand #'||c.id))
      order by c.nickname,c.id) from public.hommio_brand_member m join public.customer c on c.id = m.brand_customer_id
      where m.member_customer_id = actor_id and c.status = 1), '[]'::jsonb)
  );
end;
$$;
revoke all on function public.hommio_brand_team(uuid,text,text,uuid) from public, anon, authenticated;
grant execute on function public.hommio_brand_team(uuid,text,text,uuid) to service_role;
notify pgrst, 'reload schema';
