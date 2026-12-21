"""Auth-issued local identities exercise one scoped, test-only control transaction."""
import importlib.util
import json
import secrets
import time
import uuid
from pathlib import Path

here=Path(__file__).resolve().parent
spec=importlib.util.spec_from_file_location('stack',here/'exit-local-stack.py')
stack=importlib.util.module_from_spec(spec)
spec.loader.exec_module(stack)
stack.result={'project':stack.project,'scope':'test-only RPC in disposable local Supabase','checks':{}}
stack.report=here/'exit-local-control-result.json'
check=stack.check
suffix=uuid.uuid4().hex[:10]
role='h02t_op_'+suffix
func='h02t_withdraw_'+suffix
sc,other,subject,permit,request_id=[str(uuid.uuid4()) for _ in range(5)]
customer=991100
actors=[]


def login():
    email='ctrl-'+uuid.uuid4().hex+'@example.invalid'
    password=secrets.token_urlsafe(26)
    code,body=stack.call('POST','/auth/v1/admin/users',stack.service,body={'email':email,'password':password,'email_confirm':True})
    assert code==200
    principal=str(uuid.UUID(json.loads(body)['id']))
    actors.append(principal)
    code,body=stack.call('POST','/auth/v1/token?grant_type=password',stack.anon,body={'email':email,'password':password})
    assert code==200
    return principal,json.loads(body)['access_token']


def main():
    operator,op_token=login()
    _,consumer_token=login()
    # NOLOGIN role may operate only on the two disposable scope IDs. The definer uses (nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'sub')::uuid
    # supplied by the real gateway. Function accepts no principal, policy or free-form chat text.
    stack.db(f"""begin;
      insert into public.customer(id) values({customer}) on conflict(id) do nothing;
      insert into hi.scope(customer_id,channel,scope_id,provider,account_ref,store_ref,scope_kind,state)
      values({customer},'dtc','{sc}','local','test','{sc}','store','active'),({customer},'dtc','{other}','local','test','{other}','store','active');
      insert into hi.subject(customer_id,channel,scope_id,id,kind,opaque_ref,key_version,started_at)
      values({customer},'dtc','{sc}','{subject}','person','test',1,now());
      insert into hi.permission(customer_id,channel,scope_id,id,subject_id,purpose,policy_version,basis_ref,revision,effective_at,available_at,expires_at,state)
      values({customer},'dtc','{sc}','{permit}','{subject}','profile','fixture','{request_id}',1,now()-interval '1 day',now()-interval '1 day',now()+interval '30 days','allow');
      insert into hi.actor_grant(customer_id,channel,scope_id,principal,permission,issued_at,expires_at,granted_by)
      values({customer},'dtc','{sc}','{operator}','profile_control',now()-interval '1 minute',now()+interval '1 hour','{operator}');
      create role {role} nologin nobypassrls;grant {role} to postgres;
      grant usage on schema hi to {role};
      grant select on hi.actor_grant,hi.subject,hi.permission,hi.audit to {role};
      grant update(epoch) on hi.subject to {role};
      grant insert on hi.permission,hi.audit,hi.tombstone to {role};"""+''.join(
        f"""create policy {role} on hi.{table} to {role} using (customer_id={customer} and channel='dtc' and scope_id in ('{sc}','{other}'))
        with check(customer_id={customer} and channel='dtc' and scope_id in ('{sc}','{other}'));""" for table in ('actor_grant','subject','permission','audit','tombstone'))+f"""
      grant create on schema public to {role};
      create function public.{func}(store_id uuid,person_id uuid,request_key uuid)
      returns text language plpgsql security definer set search_path='' as $body$
      declare verified_actor uuid:=(nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'sub')::uuid; prior hi.permission%rowtype; current_epoch bigint;
      begin
        if verified_actor is null or not exists(select from hi.actor_grant where customer_id={customer} and channel='dtc'
          and scope_id=store_id and principal=verified_actor and permission='profile_control' and issued_at<=now()
          and expires_at>now() and revoked_at is null) then return 'denied';end if;
        select epoch into current_epoch from hi.subject where customer_id={customer} and channel='dtc' and scope_id=store_id
          and id=person_id and kind='person' for update;
        if not found then return 'denied';end if;
        if exists(select from hi.audit where customer_id={customer} and channel='dtc' and scope_id=store_id and actor=(nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'sub')::uuid
          and request_id=request_key and operation='withdraw' and target_digest=pg_catalog.sha256(pg_catalog.convert_to(person_id::text,'UTF8')))
          then return 'replayed';end if;
        select * into prior from hi.permission where customer_id={customer} and channel='dtc' and scope_id=store_id
          and subject_id=person_id and purpose='profile' and available_at<=now() and effective_at<=now() order by revision desc limit 1;
        if not found or prior.state<>'allow' or prior.expires_at<=now() then return 'inactive';end if;
        insert into hi.permission(customer_id,channel,scope_id,subject_id,purpose,policy_version,basis_ref,revision,effective_at,available_at,expires_at,state,supersedes)
        values({customer},'dtc',store_id,person_id,'profile','fixture',request_key,prior.revision+1,now(),now(),prior.expires_at,'withdrawn',prior.id);
        update hi.subject set epoch=epoch+1 where customer_id={customer} and channel='dtc' and scope_id=store_id and id=person_id;
        insert into hi.audit(customer_id,channel,scope_id,actor,operation,resource_class,target_digest,request_id,reason,policy_version)
        values({customer},'dtc',store_id,verified_actor,'withdraw','person',pg_catalog.sha256(pg_catalog.convert_to(person_id::text,'UTF8')),request_key,'verified fixture','fixture');
        insert into hi.tombstone(customer_id,channel,scope_id,target_digest,purpose,epoch,cut_at,hold_until,reason,request_ref)
        values({customer},'dtc',store_id,pg_catalog.sha256(pg_catalog.convert_to(person_id::text,'UTF8')),'profile',current_epoch+1,now(),prior.expires_at,'verified fixture',request_key);
        return 'withdrawn';
      end $body$;
      alter function public.{func} owner to {role};revoke create on schema public from {role};
      revoke all on function public.{func} from public,anon,service_role;
      grant execute on function public.{func} to authenticated;notify pgrst,'reload schema';commit;""")
    def invoke(scope,token,principal=subject):
        for _ in range(25):
            status,content=stack.call('POST','/rest/v1/rpc/'+func,stack.anon,token,{'store_id':scope,'person_id':principal,'request_key':request_id})
            if status!=404:break
            time.sleep(.12)
        return [status,json.loads(content)]
    def read():
        return stack.db(f"""select (select count(*) from hi.permission where scope_id='{sc}')||'|'||
          (select epoch from hi.subject where id='{subject}')||'|'||(select count(*) from hi.audit where scope_id='{sc}')||'|'||
          (select count(*) from hi.tombstone where scope_id='{sc}')""")
    try:
        check('separate authenticated consumer has no control grant',invoke(sc,consumer_token),[200,'denied'])
        check('operator is restricted to assigned store',invoke(other,op_token),[200,'denied'])
        check('unrelated person remains inaccessible',invoke(sc,op_token,str(uuid.uuid4())),[200,'denied'])
        check('denied requests have zero state changes',read(),'1|1|0|0')
        check('authorized scoped control',invoke(sc,op_token),[200,'withdrawn'])
        check('verified retry is idempotent',invoke(sc,op_token),[200,'replayed'])
        check('one revision one generation one audit one cutoff',read(),'2|2|1|1')
        check('old history remains available to authorized audit',stack.db(f"select string_agg(state,',' order by revision) from hi.permission where scope_id='{sc}'"),'allow,withdrawn')
        stack.db(f"update hi.actor_grant set revoked_at=now() where scope_id='{sc}' and principal='{operator}'")
        check('current operator revocation applies even to old requests',invoke(sc,op_token),[200,'denied'])
    finally:
        stack.db(f"""begin;drop function public.{func}(uuid,uuid,uuid);drop owned by {role};drop role {role};notify pgrst,'reload schema';commit;""")
    print('control checks',len(stack.result['checks']))


if __name__=='__main__':
    try:main()
    except stack.subprocess.CalledProcessError as error:
        print('isolated SQL error:',error.stderr[:650]);raise SystemExit(1)
    finally:
        for actor in actors:stack.call('DELETE','/auth/v1/admin/users/'+actor,stack.service)
