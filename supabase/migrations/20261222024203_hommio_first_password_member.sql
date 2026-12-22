create function public.hommio_first_password_member(p_email text)
returns boolean language sql stable security definer set search_path='' as $$
  select exists (
    select 1 from auth.users u
    join public.customer c on c.auth_user_id=u.id
    join public.hommio_brand_member m on m.member_customer_id=c.id
    join public.customer owner_account on owner_account.id=m.brand_customer_id
    where lower(u.email)=p_email and nullif(u.encrypted_password,'') is null
      and u.email_confirmed_at is not null and u.deleted_at is null
      and (u.banned_until is null or u.banned_until<=now())
      and c.status in (1,6) and owner_account.status=1
      and not (coalesce(u.raw_app_meta_data,'{}') ? 'hommio_shopify')
      and p_email not like '%@shopify.hommio.invalid'
  )
$$;
revoke all on function public.hommio_first_password_member(text) from public,anon,authenticated;
grant execute on function public.hommio_first_password_member(text) to service_role;
notify pgrst,'reload schema';
