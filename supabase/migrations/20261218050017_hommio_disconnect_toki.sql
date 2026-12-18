-- Keep the original ledger/rule/threshold guards. Only this integration trigger
-- needs to recognise a completed move back to the native points program.
create function public.hommio_guard_toki_binding() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
  if tg_op <> 'INSERT' and old.provider='toki' and old.status='ready' then
    if tg_op='UPDATE' and new.customer_id=old.customer_id and new.provider='toki'
        and new.status='missing_secret' and new.secret_ref is null
        and exists (select from public.hommio_points_provider where customer_id=old.customer_id and provider='hommio') then
      return new;
    end if;
    if tg_op='DELETE' or (new.customer_id,new.provider,new.status) is distinct from (old.customer_id,old.provider,old.status) then
      raise exception 'Disconnect Toki before changing its points program.' using errcode='55000';
    end if;
  end if;
  if tg_op='DELETE' then return old; end if;
  if new.provider='toki' and new.status='ready' then
    perform public.hommio_select_points_provider(new.customer_id,'toki');
  end if;
  return new;
end $$;
revoke all on function public.hommio_guard_toki_binding() from public,anon,authenticated;
create or replace trigger hommio_program_integration before insert or update or delete
  on public.hommio_integration for each row execute function public.hommio_guard_toki_binding();

-- The service role cannot update hommio_points_provider directly. Limit that
-- privilege to this transition, serialized with activation and Shopify claims.
create schema if not exists hommio_loyalty_private;
revoke all on schema hommio_loyalty_private from public, anon, authenticated;
grant usage on schema hommio_loyalty_private to service_role;
create function hommio_loyalty_private.disconnect_toki(p_customer bigint) returns void
language plpgsql security definer set search_path='' as $$
declare
  binding public.hommio_integration%rowtype;
begin
  perform pg_advisory_xact_lock(hashtextextended('hommio-points:'||p_customer,0));
  perform 1 from public.hommio_toki_oauth where customer_id=p_customer for update;
  select * into binding from public.hommio_integration
    where customer_id=p_customer and provider='toki' for update;
  if not found or binding.status <> 'ready' then return; end if;

  update public.hommio_points_provider set provider='hommio'
    where customer_id=p_customer and provider='toki';
  update public.hommio_integration set status='missing_secret',secret_ref=null,checked_at=clock_timestamp(),
    toki_reauthorization_required=false,toki_memberships_synced_at=null,toki_redemption_url=null
    where customer_id=p_customer and provider='toki';

  -- Invalidate in-flight callbacks and refresh leases, including an older
  -- OAuth grant if the brand subsequently switched to a merchant key.
  update public.hommio_toki_oauth set state_hash=null,consumed=false,valid_until=null,started_at=null,
    proposed_url=null,refresh_owner=null,refresh_until=null,last_result=null where customer_id=p_customer;
  if found then
    perform public.fc_vault_store_secret('HOMMIO_TOKI_PENDING_'||p_customer,'{}');
    perform public.fc_vault_store_secret('HOMMIO_TOKI_GRANT_'||p_customer,'{}');
    perform public.fc_vault_store_secret('HOMMIO_TOKI_OAUTH_'||p_customer,'{}');
  end if;
  if binding.secret_ref='HOMMIO_TOKI_KEY_'||p_customer then
    perform public.fc_vault_store_secret('HOMMIO_TOKI_KEY_'||p_customer,'{}');
  end if;
end $$;
revoke all on function hommio_loyalty_private.disconnect_toki(bigint) from public,anon,authenticated;
grant execute on function hommio_loyalty_private.disconnect_toki(bigint) to service_role;

create function public.hommio_disconnect_toki(p_customer bigint) returns void
language sql security invoker set search_path='' as $$
  select hommio_loyalty_private.disconnect_toki(p_customer)
$$;
revoke all on function public.hommio_disconnect_toki(bigint) from public,anon,authenticated;
grant execute on function public.hommio_disconnect_toki(bigint) to service_role;
