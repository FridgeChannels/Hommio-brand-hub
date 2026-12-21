"""Restore the community bookmark operation ledger in a new, private local database."""
from datetime import datetime, timezone
from pathlib import Path
from uuid import uuid4
import json
import subprocess

here = Path(__file__).resolve().parent
prefix = ['docker', '--host', 'unix:///Users/markbai/.colima/h02t/docker.sock',
          'exec', '-i', 'supabase_db_h02t-handson']
source = 'postgres'
target = 'p0a_community_save_' + uuid4().hex
table = 'hi.community_save_operation'


def run(command, payload=b''):
    return subprocess.run(prefix + command, input=payload, capture_output=True,
                          check=True, timeout=60).stdout


def sql(db, query):
    return run(['psql', '-U', 'supabase_admin', '-d', db, '-XqAt', '-v', 'ON_ERROR_STOP=1'],
               query.encode()).decode().strip()


archive = run(['pg_dump','-U','supabase_admin','-d',source,'-Fc','-t',table])
sql(source,'create database '+target+' template template0')
try:
    sql(source,'revoke connect on database '+target+' from public')
    sql(target,'create schema hi; create table hi.subject(customer_id bigint,channel text,scope_id uuid,id uuid,sn text,primary key(customer_id,channel,scope_id,id,sn))')
    sql(target,sql(source,"select distinct format('insert into hi.subject values (%L,%L,%L,%L,%L);',customer_id,channel,scope_id,subject_id,sn) from "+table))
    run(['pg_restore','-U','supabase_admin','--exit-on-error','-d',target],archive)
    signature="select count(*),md5(string_agg(to_jsonb(o)::text,'' order by operation_id)) from "+table+" o"
    content = sql(target,signature)
    assert content == sql(source,signature)
    history = sql(target,"select array_agg(saved order by occurred_at) from "+table+" where customer_id=9017 and sn='DEMO-P0A-SAVED' and changed and post_id='90170000-0000-4000-8000-000000000031'")
    assert history == '{t,f}'
    assert sql(target,"select relrowsecurity and relforcerowsecurity and not has_table_privilege('anon',oid,'select') and not has_table_privilege('authenticated',oid,'select') and not has_table_privilege('service_role',oid,'select') from pg_class where oid='"+table+"'::regclass") == 't'
    assert sql(target,"select count(*) from pg_constraint where conrelid='"+table+"'::regclass and contype='f' and convalidated") == '1'
    result={'at':datetime.now(timezone.utc).isoformat(),'archive':table,'rows':int(content.split('|')[0]),'fieldsMatch':True,'changes':[True,False],'forcedRls':True,'validatedForeignKeys':1,'parentCoverage':'subject keys only'}
finally:
    sql(source,'drop database '+target)
(here/'p0a-community-save-restore.json').write_text(json.dumps(result,indent=2)+'\n')
print(result)
