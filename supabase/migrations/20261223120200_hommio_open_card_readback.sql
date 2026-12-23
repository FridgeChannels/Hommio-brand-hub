create or replace function public.hommio_finish_toki_rule_reconciled(p_id uuid,p_lease uuid,p_version bigint,
 p_external text,p_ok boolean,p_rejected boolean,p_missing boolean,p_error text)
returns void language plpgsql set search_path='' as $$
declare rule public.hommio_toki_activity_rule%rowtype; can_recover boolean; release_attempt boolean; active_store boolean;
begin
 if p_error is not null and p_error not in ('ACTIVITY_NOT_FOUND','MAPPED_SETTINGS_MISMATCH','UNKNOWN_RESULT','BAD_USER_INPUT','FORBIDDEN','NOT_FOUND','CONFLICT',
   'UNAUTHENTICATED','GRAPHQL_VALIDATION_FAILED','HTTP_400','HTTP_401','HTTP_403','HTTP_404','HTTP_405','HTTP_422','HTTP_429') then
   p_error:='UNKNOWN_RESULT';
 end if;
 select * into rule from public.hommio_toki_activity_rule where id=p_id and lease=p_lease for update;
 if not found then return; end if;
 active_store:=exists(select from public.hommio_integration i join public.customer_shopify_config s on s.customer_id=i.customer_id and s.shop_domain=i.toki_shop_domain and s.status='active'
     where i.customer_id=rule.customer_id and i.provider='toki' and i.status='ready' and i.toki_shop_domain=rule.shop_domain
       and not coalesce(i.toki_reauthorization_required,false));
 can_recover:=p_missing and not p_ok and not p_rejected and rule.attempted_version=p_version
   and rule.external_id is null and rule.synced_version is null
   and active_store
   and not exists(select from public.hommio_toki_activity_event e where e.rule_id=p_id and
      (e.activity_id is not null or e.state in ('verify','confirmed','pending_provider','denied')));
 -- An uncertain update can only be retried against the same owned activity.
 if p_error='MAPPED_SETTINGS_MISMATCH' then
   can_recover:=not p_ok and not p_rejected and not p_missing
     and rule.rule_key='open_card' and rule.attempted_version=p_version
     and rule.external_id is not null and rule.external_id=p_external
     and active_store;
   -- A failed verification never assigns a new mapping.
   p_external:=null;
 end if;
 if can_recover then
   release_attempt:=rule.last_sync_error=p_error and rule.verification_missing_at is not null and rule.verification_missing_at<=clock_timestamp()-interval '2 minutes';
   update public.hommio_toki_activity_rule set lease=null,
     attempted_version=case when release_attempt then null else attempted_version end,
     attempted_desired=case when release_attempt then null else attempted_desired end,
     verification_missing_at=case when release_attempt then null else coalesce(verification_missing_at,clock_timestamp()) end,
     last_sync_error=p_error,sync_status=case when release_attempt then 'pending' else 'verify' end,
     next_at=case when release_attempt then now() else greatest(now()+interval '2 minutes',clock_timestamp()+interval '2 minutes') end
   where id=p_id;
   return;
 end if;
 perform public.hommio_finish_toki_rule(p_id,p_lease,p_version,p_external,p_ok,p_rejected);
 update public.hommio_toki_activity_rule set verification_missing_at=null,last_sync_error=case when p_ok then null else p_error end where id=p_id;
end $$;

revoke all on function public.hommio_finish_toki_rule_reconciled(uuid,uuid,bigint,text,boolean,boolean,boolean,text) from public,anon,authenticated;
grant execute on function public.hommio_finish_toki_rule_reconciled(uuid,uuid,bigint,text,boolean,boolean,boolean,text) to service_role;
