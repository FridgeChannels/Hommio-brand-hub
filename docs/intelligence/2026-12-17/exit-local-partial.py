"""Isolated mixed installation and two-worker recovery. Only creates disposable h02t databases."""
import importlib.util
import json
import re
import subprocess
import sys
import uuid
from pathlib import Path
import psycopg

here=Path(__file__).resolve().parent
spec=importlib.util.spec_from_file_location('lab',here/'local-list-setup.py')
lab=importlib.util.module_from_spec(spec);spec.loader.exec_module(lab)
fresh=lambda:uuid.uuid4().hex[:10]
before=(lab.root/'exit-before-db').read_text().strip()
seed=(lab.root/'exit-enriched-db').read_text().strip()
assert all(re.fullmatch(r'h02t_exit_[0-9a-f]{10}',n) for n in [before,seed])
for n in (before,seed):lab.require_local(n)
db='h02t_mixed_'+fresh()
lab.query(seed,'create database '+db+' template '+before);lab.require_local(db)
q=lambda s:lab.query(db,s)
report={'database':db,'checks':{}}
def check(name,actual,expected):
    report['checks'][name]={'actual':actual,'expected':expected,'passed':actual==expected}
    (here/'exit-local-partial-result.json').write_text(json.dumps(report,indent=2)+'\n')
    assert actual==expected,(name,actual,expected)
# Detect a genuinely invalid index left by failed concurrent construction on the current test index only.
q("create table h02t_index_input(k int);insert into h02t_index_input values(1),(1)")
failure=lab.sql(db,"create unique index concurrently hi_event_owner on h02t_index_input(k)")
check('concurrent index build failed on duplicate synthetic keys',failure.returncode!=0 and 'duplicated' in failure.stderr,True)
flags=q("select indisvalid,indisready,indrelid::regclass from pg_index where indexrelid='hi_event_owner'::regclass")
check('unusable same-name index is detected and hi remains uninstalled',flags+'|'+q("select to_regnamespace('hi') is null"),'f|f|h02t_index_input|t')
q("drop index public.hi_event_owner")
q("alter table hommio_product add column source_scope_id text")
check('wrong preexisting column blocks upgrade',q("select format_type(atttypid,atttypmod) from pg_attribute where attrelid='hommio_product'::regclass and attname='source_scope_id'"),'text')
# Only the newly added, empty fixture column is removed.
check('scratch column holds no data',q("select count(*) from hommio_product where source_scope_id is not null"),'0')
q("alter table hommio_product drop column source_scope_id")
q("create unique index concurrently h02t_equivalent_key on hommio_event(id,customer_id,channel)")
eq=q("""select count(*) from pg_index i where i.indrelid='hommio_event'::regclass and i.indisunique and i.indisvalid
  and i.indisready and i.indpred is null and i.indexprs is null and i.indnkeyatts=3 and
  (select array_agg(attname::text order by k.ord) from unnest(i.indkey) with ordinality k(att,ord) join pg_attribute a
   on a.attrelid=i.indrelid and a.attnum=k.att)=array['id','customer_id','channel']""")
check('equivalent valid legacy event key can be reused',eq,'1')
keys=(here/'candidate-public-keys.sql').read_text()
event=re.search(r'create unique index concurrently hi_event_owner\s+on public.hommio_event\([^;]+;',keys)
assert event
q(keys.replace(event[0],''))
for n in ['candidate-foundation.sql','candidate-profile-membership.sql','candidate-delivery.sql']:
    q((here/n).read_text())
q("alter table hommio_product add constraint h02t_old_scope foreign key(customer_id,channel,source_scope_id) references hi.scope(customer_id,channel,scope_id) not valid")
check('incomplete scope constraint detected',q("select array_length(confkey,1),convalidated from pg_constraint where conname='h02t_old_scope'"),'3|f')
q((here/'candidate-product-scope-post.sql').read_text())
check('add then validate the store type before removing old FK',q("select array_length(confkey,1),convalidated from pg_constraint where conname='hi_product_store_scope'"),'4|t')
q("alter table hommio_product drop constraint h02t_old_scope")
parts=subprocess.check_output([sys.executable,str(here/'render-fact-partitions.py'),'2026-12'],text=True)
marker='create table hi.fact_202701'
part1,part2=parts.split(marker)
q(part1+'commit;')
check('partial partition window detected',q("select to_regclass('hi.fact_202612') is not null,to_regclass('hi.fact_202701') is null"),'t|t')
q('begin;'+marker+part2)
check('only missing month installed and closed',q("select count(*) from pg_class where oid in ('hi.fact_202612'::regclass,'hi.fact_202701'::regclass) and relrowsecurity and relforcerowsecurity"),'2')
check('prior business card still visible',q("set role service_role;select brand from hommio_card_context('SHARED-LOCAL')"),'Local Kitchen')
lease_db='h02t_lease_'+fresh();lab.query(seed,'create database '+lease_db+' template '+seed);lab.require_local(lease_db)
def connection():
    return psycopg.connect(host=str(lab.root/'socket'),port=55471,dbname=lease_db,user='supabase_admin',autocommit=True,
                           options='-c statement_timeout=4000')
with connection() as a,connection() as b:
    job,first,second=[uuid.uuid4() for _ in range(3)]
    a.execute("""insert into hi.job(customer_id,channel,scope_id,id,receipt_id,job_type,dedupe_key,processor_version,input_rev,epoch,priority,status,expires_at)
      select customer_id,channel,scope_id,%s,id,'replay','local','v1',1,1,1,'queued',now()+interval '1 day' from hi.receipt where source_key='fixture/question/1'""",(job,))
    a.execute('begin')
    guard="select id from hi.job where id=%s and status='queued' for update skip locked"
    check('first worker holds job',a.execute(guard,(job,)).fetchone()[0]==job,True)
    check('second worker skips locked job',b.execute(guard,(job,)).fetchone(),None)
    a.execute("update hi.job set status='running',lease_id=%s,lease_until=now()+interval '10 seconds',attempts=1 where id=%s",(first,job));a.execute('commit')
    # Fixed comparative time avoids sleeps; no modification of host time.
    cutoff=b.execute("select lease_until+interval '1 second' from hi.job where id=%s",(job,)).fetchone()[0]
    check('expired lease reassigned',b.execute("update hi.job set lease_id=%s,lease_until=%s::timestamptz+interval '10 seconds',attempts=attempts+1 where id=%s and status='running' and lease_until<=%s",(second,cutoff,job,cutoff)).rowcount,1)
    finish="update hi.job set status='done' where id=%s and lease_id=%s and lease_until>%s and status='running'"
    check('late earlier worker cannot commit completion',a.execute(finish,(job,first,cutoff)).rowcount,0)
    check('new worker completes exactly once',b.execute(finish,(job,second,cutoff)).rowcount,1)
    check('replayed completion has no effect',b.execute(finish,(job,second,cutoff)).rowcount,0)
print(len(report['checks']),'partial installation and worker checks passed')
