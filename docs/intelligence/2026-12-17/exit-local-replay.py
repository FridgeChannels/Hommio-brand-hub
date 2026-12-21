"""E03/E04/E08. Verify environment, dedupe, source time and current cutoff on real private tables."""
import importlib.util
import json
import re
import uuid
from pathlib import Path
import psycopg

here=Path(__file__).resolve().parent
spec=importlib.util.spec_from_file_location('lab',here/'local-list-setup.py')
lab=importlib.util.module_from_spec(spec);spec.loader.exec_module(lab)
seed=(lab.root/'exit-enriched-db').read_text().strip()
assert re.fullmatch(r'h02t_exit_[0-9a-f]{10}',seed)
lab.require_local(seed)
db='h02t_replay_'+uuid.uuid4().hex[:10]
lab.query(seed,'create database '+db+' template '+seed)
lab.require_local(db)
report={'db':db,'checks':{}}
def check(label,actual,expected):
    report['checks'][label]={'actual':actual,'expected':expected,'passed':actual==expected}
    (here/'exit-local-replay-result.json').write_text(json.dumps(report,indent=2)+'\n')
    assert actual==expected,label
with psycopg.connect(host=str(lab.root/'socket'),port=55471,user='supabase_admin',dbname=db,autocommit=True) as c:
    def scalar(stmt,args=()):return c.execute(stmt,args).fetchone()[0]
    scopes={}
    for brand in [1,2]:
        sc,person,permit,definition=[uuid.uuid4() for _ in range(4)]
        scopes[brand]=(sc,person,permit)
        args=dict(brand=brand,sc=sc,p=person,permit=permit,d=definition)
        c.execute("""insert into hi.scope(customer_id,channel,scope_id,provider,account_ref,store_ref,scope_kind,state)
        values(%(brand)s,'dtc',%(sc)s,'local','fixture','replay','store','active')""",args)
        c.execute("""insert into hi.subject(customer_id,channel,scope_id,id,kind,opaque_ref,key_version,started_at)
        values(%(brand)s,'dtc',%(sc)s,%(p)s,'person','test',1,'2026-12-01')""",args)
        c.execute("""insert into hi.permission(customer_id,channel,scope_id,id,subject_id,purpose,policy_version,basis_ref,revision,effective_at,available_at,expires_at,state)
        values(%(brand)s,'dtc',%(sc)s,%(permit)s,%(p)s,'analyse','fixture',gen_random_uuid(),1,'2026-12-01','2026-12-01','2028-01-01','allow')""",args)
        c.execute("""insert into hi.definition(customer_id,channel,scope_id,id,domain,namespace,code,version,subject_kind,data_type,allowed_uses,operators,rule_hash,schema_spec,valid_from,description)
        values(%(brand)s,'dtc',%(sc)s,%(d)s,'event','local','activity',1,'person','jsonb','{analyse}','{}','v1','{}','2026-12-01','fixture')""",args)
        for env in ['live','demo','preview','test','legacy']:
            for attempt in (0,1):
                with c.transaction():
                    args.update(env=env,received='2027-01-01' if attempt==0 else '2027-01-02')
                    saved=c.execute("""insert into hi.receipt(customer_id,channel,scope_id,source_kind,source_key,source_revision,occurred_at,received_at,schema_version,environment,digest,primary_subject,actor_epoch,purpose,permission_id,expires_at,producer_kind,origin_system)
                    values(%(brand)s,'dtc',%(sc)s,'activity','stable',1,'2026-12-31 23:59:50+00',%(received)s,1,%(env)s,'digest',%(p)s,1,'analyse',%(permit)s,'2027-06-01','sdk','fixture')
                    on conflict(customer_id,channel,scope_id,environment,source_kind,source_key,source_revision) do nothing returning id""",args).fetchone()
                    if saved:
                        args['receipt']=saved[0]
                        c.execute("""insert into hi.receipt_use(customer_id,channel,scope_id,receipt_id,source_subject_id,purpose,permission_id,permission_revision,recorded_at)
                        values(%(brand)s,'dtc',%(sc)s,%(receipt)s,%(p)s,'analyse',%(permit)s,1,%(received)s)""",args)
                        c.execute("""insert into hi.fact(customer_id,channel,scope_id,receipt_id,received_at,event_name,definition_id,source_code,properties,validity)
                        values(%(brand)s,'dtc',%(sc)s,%(receipt)s,%(received)s,'activity',%(d)s,'sdk','{}','eligible')""",args)
    c.execute("""create temp view authorized_fact as select r.customer_id,r.scope_id,r.occurred_at,f.tableoid::regclass as leaf from hi.receipt r
      join hi.fact f on (f.customer_id,f.channel,f.scope_id,f.receipt_id,f.received_at)=(r.customer_id,r.channel,r.scope_id,r.id,r.received_at)
      join hi.scope s on (s.customer_id,s.channel,s.scope_id)=(r.customer_id,r.channel,r.scope_id)
      join hi.subject u on (u.customer_id,u.channel,u.scope_id,u.id)=(r.customer_id,r.channel,r.scope_id,r.primary_subject)
      join lateral(select state,expires_at from hi.permission p where (p.customer_id,p.channel,p.scope_id,p.subject_id,p.purpose)=
      (r.customer_id,r.channel,r.scope_id,u.id,r.purpose) and effective_at<='2027-01-05' and available_at<='2027-01-05'
      order by revision desc limit 1) permission on true
      where r.environment='live' and f.validity='eligible' and s.state='active' and u.epoch=r.actor_epoch
      and permission.state='allow' and permission.expires_at>'2027-01-05'
      and not exists(select from hi.tombstone t where (t.customer_id,t.channel,t.scope_id,t.purpose)=(r.customer_id,r.channel,r.scope_id,r.purpose)
      and target_digest=extensions.digest(u.id::text,'sha256') and cut_at<='2027-01-05')""")
    for brand,(sc,_,_) in scopes.items():
        check('brand '+str(brand)+' five environments, one row each after retry',scalar('select count(*) from hi.receipt where scope_id=%s',(sc,)),5)
        check('brand '+str(brand)+' December activity / January receipt / only live',scalar("select count(*) from authorized_fact where customer_id=%s and scope_id=%s and leaf='hi.fact_202701'::regclass and (occurred_at at time zone 'UTC')::date='2026-12-31'",(brand,sc)),1)
    sc,person,permit=scopes[1]
    with c.transaction():
        c.execute("update hi.scope set state='paused' where scope_id=%s",(sc,))
        check('paused tenant contributes no eligible observations',scalar('select count(*) from authorized_fact where scope_id=%s',(sc,)),0)
        check('other tenant serving unchanged',scalar('select count(*) from authorized_fact where scope_id=%s',(scopes[2][0],)),1)
    c.execute("update hi.scope set state='active' where scope_id=%s",(sc,))
    c.execute("""insert into hi.tombstone(customer_id,channel,scope_id,target_digest,purpose,epoch,cut_at,hold_until,reason,request_ref)
      values(1,'dtc',%s,extensions.digest(%s::text,'sha256'),'analyse',2,'2027-01-04','2028-01-01','test confirmed cutoff',gen_random_uuid())""",(sc,person))
    check('restoring service does not republish cut-off historical evidence',scalar('select count(*) from authorized_fact where scope_id=%s',(sc,)),0)
    check('other tenant still has one live fact',scalar('select count(*) from authorized_fact where scope_id=%s',(scopes[2][0],)),1)
print(len(report['checks']),'mixed environment and replay assertions passed')
