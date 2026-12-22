-- Bind first-password permission to the specific account at issuance or resend.
alter table public.hommio_brand_invitation add column first_password_user_id uuid
  references auth.users(id) on delete set null;

create function public.hommio_bind_invitation_password() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  new.first_password_user_id := null;
  if new.status='pending' and new.token_hash is not null then
    select id into new.first_password_user_id from auth.users
      where lower(email)=new.email and nullif(encrypted_password,'') is null
        and deleted_at is null and email_confirmed_at is not null and is_sso_user is not true;
  end if;
  return new;
end;
$$;
revoke all on function public.hommio_bind_invitation_password() from public,anon,authenticated;
create trigger bind_first_password before insert or update of token_hash
  on public.hommio_brand_invitation for each row execute function public.hommio_bind_invitation_password();

-- With no digest, report whether the form should request a first password.
-- With a digest, commit the membership and the first password together.
create function public.hommio_invitation_first_password(p_hash text,p_digest text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  recipient uuid;
  grant_row jsonb;
begin
  select u.id into recipient from public.hommio_brand_invitation i
    join auth.users u on u.id=i.first_password_user_id and lower(u.email)=i.email
    where i.token_hash=p_hash and i.status='pending' and i.expires_at>clock_timestamp()
      and nullif(u.encrypted_password,'') is null and u.deleted_at is null
      and u.email_confirmed_at is not null and u.is_sso_user is not true
      and (u.banned_until is null or u.banned_until<=now())
    for update of i,u;
  if not found then return null; end if;
  if p_digest is null then return '{"firstPassword":true}'::jsonb; end if;
  if p_digest !~ '^\$2b\$12\$[./A-Za-z0-9]{53}$' then return null; end if;
  grant_row := public.hommio_invitation(recipient,'accept',null,p_hash,null);
  if grant_row is null then return null; end if;
  update auth.users set encrypted_password=p_digest,updated_at=now(),
    recovery_token='',recovery_sent_at=null where id=recipient;
  return grant_row || jsonb_build_object('userId',recipient);
end;
$$;
revoke all on function public.hommio_invitation_first_password(text,text) from public,anon,authenticated;
grant execute on function public.hommio_invitation_first_password(text,text) to service_role;
notify pgrst,'reload schema';
