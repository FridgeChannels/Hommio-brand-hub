"""Run both orderings with three native connections and a verified waiter, no third-party network."""
import importlib.util
import json
import re
import time
import uuid
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path
import psycopg

here=Path(__file__).resolve().parent
spec=importlib.util.spec_from_file_location("lab",here/"local-list-setup.py")
lab=importlib.util.module_from_spec(spec)
spec.loader.exec_module(lab)
source=(lab.root/'exit-run-db').read_text().strip()
assert re.fullmatch(r'h02t_exit_[0-9a-f]{10}',source)
lab.require_local(source)
db='h02t_sync_'+uuid.uuid4().hex[:10]
lab.query(source,'create database '+db+' template '+source)
lab.require_local(db)
report={'database':db,'utc':datetime.now(timezone.utc).isoformat(),'checks':{}}


def connection():
    return psycopg.connect(host=str(lab.root/'socket'),port=55471,dbname=db,user='supabase_admin',autocommit=True,
                           options='-c statement_timeout=8000 -c lock_timeout=6000')


def check(name,actual,expected):
    report['checks'][name]={'actual':actual,'expected':expected,'passed':actual==expected}
    (here/'exit-local-sync-result.json').write_text(json.dumps(report,indent=2)+'\n')
    assert actual==expected,(name,actual,expected)


def statements(file):
    return [s.strip() for s in re.sub(r'^--.*$','',(here/file).read_text(),flags=re.M).split(';') if s.strip()]


lock,gate=statements('publication-race-read.sql')
watermark=statements('sync-progress-read.sql')[0]
def scalar(c,stmt,args):
    return psycopg.RawCursor(c).execute(stmt,args).fetchone()[0]


def scenario(first):
    with connection() as a,connection() as b,connection() as reader,ThreadPoolExecutor(max_workers=1) as worker:
        sc,conn,batch,campaign,v1,au,msg,obj,local,actor=[uuid.uuid4() for _ in range(10)]
        campaign=str(campaign)
        pref=(1,'dtc',sc,'klaviyo','acct',campaign)
        common={'sc':sc,'conn':conn,'batch':batch,'camp':campaign,'base':v1,'au':au,'msg':msg,'obj':obj,'local':local,'actor':actor}
        def execute(c,sql):return c.execute(sql,common)
        setup=[
          "insert into hi.scope(customer_id,channel,scope_id,provider,account_ref,store_ref,scope_kind,state) values(1,'dtc',%(sc)s,'klaviyo','acct',%(camp)s,'store','active')",
          "insert into hi.connection(customer_id,channel,scope_id,id,platform,account_ref,secret_locator,generation,api_revision,grants_list,valid_from) values(1,'dtc',%(sc)s,%(conn)s,'klaviyo','acct','test',1,'fixture','{}',now())",
          """insert into hi.sync_batch(customer_id,channel,scope_id,id,connection_id,platform,account_ref,stream,mode,filter_digest,started_at,finished_at,coverage,generation,to_watermark,pages)
          values(1,'dtc',%(sc)s,%(batch)s,%(conn)s,'klaviyo','acct','campaign','baseline','a',now(),now(),'complete',1,'{"page":1}',1)""",
          """insert into hi.external_campaign_version(customer_id,channel,scope_id,id,platform,account_ref,campaign_ref,revision,source_token,source_digest,source_state,available_at,batch_id,source_archived)
          values(1,'dtc',%(sc)s,%(base)s,'klaviyo','acct',%(camp)s,1,'v1','d1','sent',now(),%(batch)s,false)""",
          """insert into hi.external_campaign_audience_version(customer_id,channel,scope_id,id,platform,account_ref,campaign_ref,campaign_version_id,audience_ref,group_refs,coverage,source_revision,source_digest,available_at,batch_id)
          values(1,'dtc',%(sc)s,%(au)s,'klaviyo','acct',%(camp)s,%(base)s,'aud','[]','complete','v1','d',now(),%(batch)s)""",
          """insert into hi.external_message_version(customer_id,channel,scope_id,id,platform,account_ref,campaign_ref,campaign_version_id,message_ref,variant_key,language_key,transport,safe_content,coverage,source_revision,source_digest,available_at,batch_id)
          values(1,'dtc',%(sc)s,%(msg)s,'klaviyo','acct',%(camp)s,%(base)s,'email','v1','en','email','{}','complete','v1','d',now(),%(batch)s)""",
          "insert into hi.object(customer_id,channel,scope_id,id,kind,origin_ref,revision,source_digest) values(1,'dtc',%(sc)s,%(obj)s,'campaign',%(camp)s,1,'d')",
          "insert into public.hommio_campaign(id,customer_id,channel,name,starts_at,ends_at) values(%(local)s,1,'dtc','Vanilla',now(),now()+interval '1 day')",
        ]
        for sql in setup:execute(reader,sql)
        def publish(c):
            reason=scalar(c,gate,(*pref,v1,'publish'))
            if reason=='pass':
                execute(c,"update public.hommio_campaign set revision=1 where id=%(local)s")
                execute(c,"insert into hi.object_revision(customer_id,channel,scope_id,object_id,revision,source_digest,published_fields,available_at) values(1,'dtc',%(sc)s,%(obj)s,1,'d','{}',now())")
                execute(c,"""insert into hi.content_publication(customer_id,channel,scope_id,id,approval_digest,source_scope_id,platform,account_ref,campaign_ref,campaign_version_id,source_audience_version_id,message_version_id,local_campaign_id,local_campaign_revision,object_id,object_revision,placement,action_key,language_key,audience_mode,purpose,approved_by,approved_at,starts_at,ends_at)
                values(1,'dtc',%(sc)s,gen_random_uuid(),extensions.digest('approved','sha256'),%(sc)s,'klaviyo','acct',%(camp)s,%(base)s,%(au)s,%(msg)s,%(local)s,1,%(obj)s,1,'for_you_banner','vanilla','en','source_campaign','display',%(actor)s,now(),now(),now()+interval '1 day')""")
                execute(c,"insert into hi.audit(customer_id,channel,scope_id,actor,operation,resource_class,target_digest,request_id,reason,policy_version) values(1,'dtc',%(sc)s,%(actor)s,'publish','banner','d',gen_random_uuid(),'local','v1')")
            return reason
        def archive(c):
            execute(c,"""insert into hi.external_campaign_version(customer_id,channel,scope_id,platform,account_ref,campaign_ref,revision,source_token,source_digest,source_state,available_at,batch_id,source_archived)
            values(1,'dtc',%(sc)s,'klaviyo','acct',%(camp)s,2,'v2','d2','sent',now(),%(batch)s,true)""")
            return 'recorded'
        writer={'publish':publish,'archive':archive}
        second='archive' if first=='publish' else 'publish'
        a.execute('begin');scalar(a,lock,pref)
        first_result=writer[first](a)
        b.execute('begin')
        waiter=worker.submit(scalar,b,lock,pref)
        deadline=time.monotonic()+3
        waiting=False
        while time.monotonic()<deadline:
            waiting=reader.execute('select %s=any(pg_blocking_pids(%s))',(a.info.backend_pid,b.info.backend_pid)).fetchone()[0]
            if waiting:break
            time.sleep(.02)
        check(first+' waiter observed',waiting,True)
        a.execute('commit');waiter.result(timeout=4)
        def snapshot():
            return [scalar(reader,gate,(*pref,v1,'serve')),
                execute(reader,"select count(*) from hi.content_publication where scope_id=%(sc)s").fetchone()[0],
                execute(reader,"select revision from public.hommio_campaign where id=%(local)s").fetchone()[0],
                execute(reader,"select count(*) from hi.audit where scope_id=%(sc)s").fetchone()[0]]
        check(first+' intermediate committed state',snapshot(),['pass',1,1,1] if first=='publish' else ['source_archived',0,0,0])
        second_result=writer[second](b);b.execute('commit')
        check(first+' publication gate and archive results',[first_result,second_result],['pass','recorded'] if first=='publish' else ['recorded','source_archived'])
        check(first+' final state',snapshot(),['source_archived',1,1,1] if first=='publish' else ['source_archived',0,0,0])
        execute(reader,"""insert into hi.sync_batch(customer_id,channel,scope_id,connection_id,platform,account_ref,stream,mode,filter_digest,started_at,finished_at,coverage,generation,pages,cursor_ref)
        values(1,'dtc',%(sc)s,%(conn)s,'klaviyo','acct','campaign','incremental','a',now(),now(),'partial',2,1,'next')""")
        args=(1,'dtc',sc,conn,'campaign',b'a')
        check(first+' interrupted stream retains prior checkpoint',list(psycopg.RawCursor(reader).execute(watermark,args).fetchone()),[1,{'page':1}])
        reader.execute('begin')
        execute(reader,"update hi.sync_batch set coverage='complete',to_watermark='{\"page\":2}' where scope_id=%(sc)s and generation=2")
        reader.execute('rollback')
        check(first+' rolled-back checkpoint invisible',scalar(reader,watermark,args),1)


for order in ('publish','archive'):scenario(order)
print(len(report['checks']),'native sync transaction checks passed')
