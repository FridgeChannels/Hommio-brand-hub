"""Private, local restore of both purpose and withdrawal histories; outside parent tables are key-only."""
from datetime import datetime, timezone
from pathlib import Path
import json
import subprocess
from uuid import uuid4

here = Path(__file__).resolve().parent
prefix = ['docker','--host','unix:///Users/markbai/.colima/h02t/docker.sock','exec','-i','supabase_db_h02t-handson']
source, target = 'postgres','p0a_purpose_'+uuid4().hex
card = json.loads((here/'p0a-purpose-set-browser.json').read_text())['sn']
import re
assert re.fullmatch('DEMO-P0A-PURPOSE-[0-9A-Z]{1,16}',card)

def run(command,data=b''):
    result=subprocess.run(prefix+command,input=data,capture_output=True,timeout=60)
    if result.returncode: raise RuntimeError(result.stderr.decode(errors='replace')[:600])
    return result.stdout

def sql(db,query):
    return run(['psql','-U','supabase_admin','-d',db,'-XqAt','-v','ON_ERROR_STOP=1'],query.encode()).decode().strip()

def restore_function(name):
    definition=sql(source,"select pg_get_functiondef(oid) from pg_proc where pronamespace='hi'::regnamespace and proname='"+name+"'")
    sql(target,definition)

archive=run(['pg_dump','-U','supabase_admin','-d',source,'-Fc','-t','hi.permission','-t','hi.tombstone'])
sql(source,'create database '+target+' template template0')
try:
    sql(source,'revoke connect on database '+target+' from public')
    sql(target,"create schema hi;create schema extensions;create extension pgcrypto with schema extensions;create table hi.scope(customer_id bigint,channel text,scope_id uuid,primary key(customer_id,channel,scope_id));create table hi.subject(customer_id bigint,channel text,scope_id uuid,id uuid,primary key(customer_id,channel,scope_id,id));")
    for table,columns in [('scope','customer_id,channel,scope_id'),('subject','customer_id,channel,scope_id,id')]:
        copied=run(['psql','-U','supabase_admin','-d',source,'-XqAt','-c',f'copy (select {columns} from hi.{table}) to stdout'])
        run(['psql','-U','supabase_admin','-d',target,'-XqAt','-v','ON_ERROR_STOP=1','-c',f'copy hi.{table} from stdin'],copied)
    restore_function('valid_source_bases')
    args=['pg_restore','-U','supabase_admin','-d',target,'--exit-on-error']
    for section in ['pre-data','data']: run(args+['--section='+section],archive)
    for fn in ['protect_source_revision','policy_grants_source','continuous_source_permission']:restore_function(fn)
    sql(target,"revoke all on all functions in schema hi from public,anon,authenticated,service_role")
    run(args+['--section=post-data'],archive)
    rows={}
    for table in ['permission','tombstone']:
        sig=f"select count(*),md5(string_agg(to_jsonb(p)::text,'' order by customer_id,channel,scope_id,id)) from hi.{table} p"
        copied=sql(target,sig);assert copied==sql(source,sig);rows[table]=int(copied.split('|')[0])
    sub=sql(source,"select id from hi.subject where customer_id=9017 and kind='card' and sn='"+card+"'")
    proof=sql(target,f"""select json_agg(json_build_object('revision',p.revision,'recipe',exists(select from hi.continuous_source_permission(p.customer_id,p.channel,p.scope_id,p.subject_id,p.purpose,p.id,greatest(p.available_at,p.effective_at),'local-recipe-analysis-v1')),'list',exists(select from hi.continuous_source_permission(p.customer_id,p.channel,p.scope_id,p.subject_id,p.purpose,p.id,greatest(p.available_at,p.effective_at),'local-list-analysis-v1'))) order by p.revision)
       from hi.permission p where p.customer_id=9017 and p.subject_id='{sub}' and p.purpose='analysis'""")
    states=json.loads(proof)
    assert len(states)==5 and all(r['recipe']==(r['revision']==5) and r['list']==(r['revision']==5) for r in states)
    assert sql(target,"select bool_and(relrowsecurity and relforcerowsecurity and not has_table_privilege('authenticated',oid,'select') and not has_table_privilege('anon',oid,'select')) from pg_class where oid in ('hi.permission'::regclass,'hi.tombstone'::regclass)")=='t'
    assert sql(target,"select count(*)=4 and bool_and(convalidated) from pg_constraint where contype='f' and conrelid in ('hi.permission'::regclass,'hi.tombstone'::regclass)")=='t'
    result={'at':datetime.now(timezone.utc).isoformat(),'rows':rows,'allFieldsMatched':True,'card':card,'allowedNowByOriginalRevision':states,'validatedForeignKeys':4,'forcedRls':True,'outsideParentKeysOnly':['hi.subject','hi.scope']}
finally:
    sql(source,'drop database '+target)
(here/'p0a-purpose-set-restore.json').write_text(json.dumps(result,indent=2)+'\n')
print(result)
