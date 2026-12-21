-- Local candidate. One authoritative timeline per tenant/store/subject/purpose.
begin;
alter table hi.permission add column if not exists source_bases jsonb;
comment on column hi.permission.source_bases is 'Explicit source policy → basis UUID in one immutable source-set-v1 purpose revision. Null denotes the existing single-policy contract.';

create or replace function hi.valid_source_bases(policy text,use_name text,grant_state text,bases jsonb)
returns boolean language plpgsql immutable set search_path='' as $$
begin
 if policy<>'source-set-v1' then return bases is null;end if;
 if use_name not in ('analysis','service') or jsonb_typeof(bases) is distinct from 'object' then return false;end if;
 if grant_state<>'allow' then return bases='{}';end if;
 return bases<>'{}' and not exists(select from jsonb_each(bases) pair where pair.key='source-set-v1'
  or pair.key !~ ('-'||use_name||'-v[1-9][0-9]{0,4}$')
  or pair.key !~ '^[a-z][a-z0-9-]{1,94}-v[1-9][0-9]{0,4}$' or jsonb_typeof(pair.value)<>'string'
  or (pair.value#>>'{}') !~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$');
end $$;
do $constraint$ begin
 if not exists(select from pg_constraint where conrelid='hi.permission'::regclass and conname='permission_explicit_sources') then
  alter table hi.permission add constraint permission_explicit_sources check (hi.valid_source_bases(policy_version,purpose,state,source_bases));
 end if;
end $constraint$;

create or replace function hi.policy_grants_source(policy text,bases jsonb,requested text)
returns boolean language sql immutable set search_path='' as $$
 select coalesce(case when policy='source-set-v1' then bases ? requested else policy=requested end,false)
$$;
-- Keep ordinary updates to pre-existing single-policy rows as before. A new source set is
-- issued explicitly. It cannot be attached to an old revision or backdated on import.
create or replace function hi.protect_source_revision() returns trigger language plpgsql set search_path='' as $$
declare prior hi.permission;
begin
 if tg_op='DELETE' then
  if exists(select from hi.permission p where (p.customer_id,p.channel,p.scope_id,p.subject_id,p.purpose)=
    (old.customer_id,old.channel,old.scope_id,old.subject_id,old.purpose) and p.policy_version='source-set-v1')
   and exists(select from hi.permission p where (p.customer_id,p.channel,p.scope_id,p.subject_id,p.purpose)=
    (old.customer_id,old.channel,old.scope_id,old.subject_id,old.purpose) and p.revision<old.revision) then
   raise exception 'Remove prior purpose revisions first' using errcode='23514';
  end if;
  return old;
 end if;
 if tg_op='UPDATE' then
  if old.policy_version='source-set-v1' or new.policy_version='source-set-v1' then
   if (to_jsonb(old)-'reason'-'revoked_at') is distinct from (to_jsonb(new)-'reason'-'revoked_at')
    or (old.revoked_at is not null and new.revoked_at is distinct from old.revoked_at)
   then raise exception 'Issue a new source revision' using errcode='23514';end if;
  end if;
  return new;
 end if;
 if new.policy_version<>'source-set-v1' then return new;end if;
 new.available_at:=greatest(new.available_at,statement_timestamp());
 select * into prior from hi.permission p where (p.customer_id,p.channel,p.scope_id,p.subject_id,p.purpose)=
 (new.customer_id,new.channel,new.scope_id,new.subject_id,new.purpose) order by revision desc limit 1 for update;
 if new.revision<>coalesce(prior.revision,0)+1 or new.supersedes is distinct from prior.id
  or new.available_at<prior.available_at or new.effective_at<prior.effective_at or new.expires_at<=new.available_at then
  raise exception 'Invalid next source revision' using errcode='23514';
 end if;
 return new;
end $$;
create or replace trigger permission_source_revision before insert or update or delete on hi.permission
 for each row execute function hi.protect_source_revision();
revoke all on function hi.valid_source_bases(text,text,text,jsonb),hi.policy_grants_source(text,jsonb,text),hi.protect_source_revision() from public,anon,authenticated,service_role;
create or replace function hi.continuous_source_permission(k bigint,ch text,sc uuid,sub uuid,use_name text,original uuid,action_at timestamptz,policy text)
returns setof hi.permission language sql stable set search_path='' as $$
 with versions as materialized (
  select p.* from hi.permission p where (p.customer_id,p.channel,p.scope_id,p.subject_id,p.purpose)=(k,ch,sc,sub,use_name)
 ), limits as (
  select b.revision as first_rev,(select max(v.revision) from versions v where greatest(v.available_at,v.effective_at)<=statement_timestamp()) as last_rev
  from versions b where b.id=original and greatest(b.available_at,b.effective_at)<=action_at and action_at<b.expires_at
 ), steps as (
  select v.*,l.first_rev,l.last_rev, greatest(v.available_at,v.effective_at) as starts,
   lag(v.id) over w as previous_id,lag(v.expires_at) over w as previous_end,
   lag(greatest(v.available_at,v.effective_at)) over w as previous_start
  from versions v cross join limits l where v.revision between l.first_rev and l.last_rev
  window w as (order by v.revision)
 ), verified as (
  select last_rev from steps group by first_rev,last_rev
  having count(*)=last_rev-first_rev+1 and bool_and(hi.policy_grants_source(policy_version,source_bases,policy) and state='allow'
   and (revoked_at is null or revoked_at>statement_timestamp())
   and (history_from is null or history_from<=action_at) and (history_until is null or action_at<history_until)
   and (revision=first_rev or (supersedes is not distinct from previous_id and starts>=previous_start and starts<=previous_end)))
 )
 select v.* from versions v join verified z on z.last_rev=v.revision where v.expires_at>statement_timestamp() and action_at<=clock_timestamp()
  and not exists(select from hi.tombstone t where (t.customer_id,t.channel,t.scope_id,t.purpose)=(k,ch,sc,use_name)
    and t.target_digest=extensions.digest(sub::text,'sha256') and t.cut_at<=statement_timestamp());
$$;
revoke all on function hi.continuous_source_permission(bigint,text,uuid,uuid,text,uuid,timestamptz,text) from public,anon,authenticated,service_role;
commit;
