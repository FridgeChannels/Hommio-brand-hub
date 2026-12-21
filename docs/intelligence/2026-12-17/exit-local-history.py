"""Replay Phase 0 profile/segment history using actual typed candidate tables and fixed T/K cutoffs."""
import importlib.util
import json
import re
import uuid
from pathlib import Path
import psycopg
from psycopg.types.json import Jsonb

here=Path(__file__).resolve().parent
spec=importlib.util.spec_from_file_location("lab",here/"local-list-setup.py")
lab=importlib.util.module_from_spec(spec);spec.loader.exec_module(lab)
seed=(lab.root/'exit-run-db').read_text().strip()
assert re.fullmatch('h02t_exit_[0-9a-f]{10}',seed)
lab.require_local(seed)
db='h02t_history_'+uuid.uuid4().hex[:10]
lab.query(seed,'create database '+db+' template '+seed)
lab.require_local(db)
report={'db':db,'mode':'synthetic typed records; trusted principal validated separately by local Auth and control drill','checks':{}}
def check(label,value,expected):
    report['checks'][label]={'actual':value,'expected':expected,'passed':value==expected}
    (here/'exit-local-history-result.json').write_text(json.dumps(report,indent=2)+'\n')
    assert value==expected,label
profile,member=[s.strip() for s in re.sub(r'--[^\n]*','',(here/'profile-member-read.sql').read_text()).split(';') if s.strip()]
with psycopg.connect(host=str(lab.root/'socket'),port=55471,dbname=db,user='supabase_admin',autocommit=True) as c:
    def row(sql,args=()):return c.execute(sql,args).fetchone()
    def insert(table,fields):
        assert re.fullmatch(r'\w+',table) and all(re.fullmatch(r'\w+',key) for key in fields)
        return c.execute('insert into hi.'+table+'('+','.join(fields)+') values('+','.join(['%s']*len(fields))+')',list(fields.values()))
    sc,actor,person,conn,identity,group,gv,permission,did,receipt,run,job=[uuid.uuid4() for _ in range(12)]
    base=dict(customer_id=1,channel='dtc',scope_id=sc)
    def add(table,**fields):return insert(table,dict(base,**fields))
    domain=dict(platform='klaviyo',account_ref='test-account')
    add('scope',provider='hommio',account_ref='test',store_ref='history-store',scope_kind='store',state='active')
    add('actor_grant',principal=actor,permission='history',issued_at='2026-01-01',expires_at='2028-01-01',granted_by=actor)
    add('subject',id=person,kind='person',opaque_ref=b'person',key_version=1,started_at='2026-01-01')
    add('connection',id=conn,**domain,secret_locator='none',generation=1,api_revision='fixture',grants_list=[],valid_from='2026-01-01')
    add('external_identity',id=identity,person_id=person,connection_id=conn,provider='klaviyo',account_ref='test-account',id_namespace='customer',key_version=1,key_digest=b'test',proof_ref=uuid.uuid4(),verified_at='2026-01-01',available_at='2026-01-01',valid_from='2026-01-01',revision=1)
    def permit(revision,state,supersedes=None):
        fields=dict(id=permission if revision==1 else uuid.uuid4(),subject_id=person,purpose='serve',revision=revision,policy_version='v1',basis_ref=uuid.uuid4(),state=state,effective_at='2026-01-01' if revision==1 else '2026-12-17',available_at='2026-01-01' if revision==1 else '2026-12-17',expires_at='2028-01-01',history_from='2026-01-01',supersedes=supersedes)
        add('permission',**fields)
    permit(1,'allow')
    add('definition',id=did,domain='property',namespace='test',code='declared_flavor',version=1,subject_kind='person',data_type='text',allowed_uses=['serve'],operators=[],rule_hash=b'v1',schema_spec=Jsonb({}),valid_from='2026-01-01',description='declared by local fixture')
    with c.transaction():
        add('receipt',id=receipt,primary_subject=person,source_kind='declaration',source_key='test-only',source_revision=1,occurred_at='2026-12-01',received_at='2026-12-01',schema_version=1,environment='test',digest=b'source',actor_epoch=1,purpose='serve',permission_id=permission,expires_at='2027-12-01',producer_kind='consumer',origin_system='test')
        add('receipt_use',receipt_id=receipt,source_subject_id=person,purpose='serve',permission_id=permission,permission_revision=1,recorded_at='2026-12-01')
    add('job',id=job,receipt_id=receipt,job_type='test_parse',dedupe_key='fixture',processor_version='1',input_rev=1,epoch=1,priority=1,status='done',expires_at='2027-12-01')
    add('run',id=run,job_id=job,attempt=1,processor='fixture',version='1',as_of='2026-12-01',started_at='2026-12-01',usage_count=Jsonb({}))
    previous=None
    for rev,known,value in [(1,'2026-12-01','vanilla'),(2,'2026-12-10','coffee')]:
        eid=uuid.uuid4()
        add('evidence',id=eid,receipt_id=receipt,subject_id=person,definition_id=did,permission_id=permission,run_id=run,kind='declared',observed_at='2026-12-01',available_at=known,valid_until='2027-01-01',corrects=previous,source_rev=rev,value_json=Jsonb(value),reason='test correction' if rev==2 else 'test declaration',purpose='serve',origin_kind='native',processor_spec_digest=b'v1',input_digest=bytes([rev]))
        add('profile_selection',subject_id=person,definition_id=did,purpose='serve',permission_id=permission,revision=rev,policy_revision='1',source_key='input-'+str(rev),state='selected',evidence_id=eid,reason_code='explicit',effective_at='2026-12-01',available_at=known,valid_until='2027-01-01')
        previous=eid
    def batch(gen,coverage):
        bid=uuid.uuid4()
        add('sync_batch',id=bid,connection_id=conn,**domain,stream='segment',mode='reconcile',filter_digest=b'person',started_at='2026-12-01',finished_at='2026-12-10',coverage=coverage,generation=gen,pages=1)
        return bid
    b1=batch(1,'complete')
    add('group_ref',id=group,**domain,group_kind='segment',remote_id='test',first_batch_id=b1)
    add('segment',id=gv,group_id=group,**domain,group_kind='segment',revision=1,state='observed',rule_coverage='unknown',source_token='v1',source_digest=bytes(32),available_at='2026-12-01',batch_id=b1)
    def observation(b,known,coverage,basis,out):
        add('membership_batch',batch_id=b,**domain,group_kind='segment',axis='person',target_id=identity,target_identity_id=identity,coverage=coverage,consistency='unproven',sealed_at=known,absence_proven=False)
        add('membership',batch_id=b,**domain,group_kind='segment',axis='person',target_id=identity,absence_proven=False,coverage=coverage,identity_id=identity,subject_id=person,group_id=group,group_version_id=gv,purpose='serve',permission_id=permission,basis=basis,result=out,effective_at='2026-12-01',observed_at=known,available_at=known,expires_at='2027-01-01')
    observation(b1,'2026-12-01','complete','listed','yes')
    observation(batch(2,'complete'),'2026-12-10','complete','explicit_nonmember','no')
    observation(batch(3,'partial'),'2026-12-13','partial','unresolved','unknown')
    c.execute("""create temp view property_rows as select p.*, e.value_json #>> '{}' value_ref,
      (e.id is not null and e.revoked_at is null) source_ok from hi.profile_selection p join hi.evidence e
      on (e.customer_id,e.channel,e.scope_id,e.id)=(p.customer_id,p.channel,p.scope_id,p.evidence_id)""")
    c.execute("""create temp view member_rows as select m.*,null::bigint source_order,(p.state='allow') source_ok,
      (p.history_from<=m.effective_at) history_ok from hi.membership m join hi.permission p
      on (p.customer_id,p.channel,p.scope_id,p.id)=(m.customer_id,m.channel,m.scope_id,m.permission_id)""")
    def read(known,as_of='2026-12-11',principal=actor):
        c.execute('drop view if exists pg_temp.request_scope')
        c.execute("""create temp view request_scope as select 1::bigint customer_id,'dtc'::text channel,
          '%s'::uuid scope_id,'%s'::uuid subject_id,'serve'::text purpose,'%s'::uuid definition_id,'%s'::uuid group_id,
          '%s'::timestamptz as_of,'%s'::timestamptz known_at,
          exists(select from hi.actor_grant where scope_id='%s' and principal='%s' and permission='history'
          and issued_at<='2026-12-18' and expires_at>'2026-12-18' and revoked_at is null) actor_ok,
          (select state='allow' and expires_at>'2026-12-18' from hi.permission where scope_id='%s' and subject_id='%s'
          and purpose='serve' and effective_at<='2026-12-18' and available_at<='2026-12-18' order by revision desc limit 1) access_ok""" % (sc,person,did,group,as_of,known,sc,principal,sc,person))
        p=c.execute(profile).fetchall();m=c.execute(member).fetchall()
        return ([p[0][1],p[0][2],m[0][1],m[0][2]] if p and m else [])
    check('before learning later correction',read('2026-12-05'),['selected','vanilla','yes','yes'])
    check('same T but later K sees correction',read('2026-12-11'),['selected','coffee','no','no'])
    check('later incomplete observation keeps historical confirmation',read('2026-12-14'),['selected','coffee','unknown','no'])
    check('expiry removes current values',read('2027-01-02','2027-01-02'),['expired',None,'unknown','no'])
    check('unassigned principal reads no rows',read('2026-12-05',principal=uuid.uuid4()),[])
    permit(2,'withdrawn',permission)
    check('current withdrawal also blocks historical read',read('2026-12-05'),[])
    check('corrections retain raw source',row("select count(*) from hi.receipt where id=%s",(receipt,))[0],1)
print('history checks',len(report['checks']))
