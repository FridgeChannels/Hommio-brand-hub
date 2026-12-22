-- Accept only for the mailbox bound to the pending invitation. The legacy
-- accept function rechecks eligibility and consumes the proof under row lock.
create function public.hommio_accept_email_invitation(p_hash text)
returns jsonb language sql security definer set search_path = '' as $$
  select public.hommio_invitation(u.id, 'accept', null, p_hash, null)
  from public.hommio_brand_invitation i
  join auth.users u on lower(u.email) = i.email and u.deleted_at is null
  where i.token_hash = p_hash and i.status = 'pending' and i.expires_at > clock_timestamp()
$$;
revoke all on function public.hommio_accept_email_invitation(text) from public, anon, authenticated;
grant execute on function public.hommio_accept_email_invitation(text) to service_role;
notify pgrst, 'reload schema';
