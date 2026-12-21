"""Restore the reviewed shopping names archive in a new, private local database."""
from datetime import datetime, timezone
from pathlib import Path
from uuid import uuid4
import json
import subprocess

here = Path(__file__).resolve().parent
prefix = ['docker', '--host', 'unix:///Users/markbai/.colima/h02t/docker.sock',
          'exec', '-i', 'supabase_db_h02t-handson']
source = 'postgres'
target = 'p0a_list_names_' + uuid4().hex
table = 'hi.list_product_label'


def run(command, payload=b''):
    return subprocess.run(prefix + command, input=payload, capture_output=True,
                          check=True, timeout=60).stdout


def sql(db, query):
    return run(['psql', '-U', 'supabase_admin', '-d', db, '-XqAt', '-v', 'ON_ERROR_STOP=1'],
               query.encode()).decode().strip()


archive = run(['pg_dump', '-U', 'supabase_admin', '-d', source, '-Fc', '-t', table])
sql(source, 'create database ' + target + ' template template0')
try:
    sql(source, 'revoke connect on database ' + target + ' from public')
    sql(target, """create schema hi; create schema extensions; create extension pgcrypto with schema extensions;
    create table hi.object_revision(customer_id bigint,channel text,scope_id uuid,object_id uuid,revision bigint,
      primary key(customer_id,channel,scope_id,object_id,revision));
    create table hi.definition(customer_id bigint,channel text,scope_id uuid,id uuid,primary key(customer_id,channel,scope_id,id));""")
    sql(target,sql(source,"select pg_get_functiondef('hi.list_label_key(text)'::regprocedure)"))
    for parent, cols in [('object_revision',['object_id','object_revision']),('definition',['definition_id'])]:
        keys = ['customer_id','channel','scope_id'] + cols
        sql(target,sql(source,"select distinct format('insert into hi."+parent+" values ("+
                       ','.join(['%L']*len(keys))+");',"+','.join(keys)+") from "+table))
    run(['pg_restore', '-U','supabase_admin','--exit-on-error','-d',target],archive)
    signature = "select count(*),md5(coalesce(string_agg(md5(to_jsonb(r)::text),'' order by id),'')) from "+table+" r"
    before, after = sql(source,signature),sql(target,signature)
    assert before == after and int(after.split('|')[0]) >= 5
    security = "select relrowsecurity and relforcerowsecurity and not has_table_privilege('authenticated','hi.list_product_label','select') from pg_class where oid='hi.list_product_label'::regclass"
    assert sql(target,security) == 't'
    constraints = "select count(*) from pg_constraint where conrelid='hi.list_product_label'::regclass and contype='f' and convalidated"
    assert sql(target,constraints) == '2'
    result = {'at':datetime.now(timezone.utc).isoformat(),'rows':int(after.split('|')[0]),
              'allRowFieldsEqual':True,'forcedRls':True,'authenticatedDirectRead':False,
              'validatedForeignKeys':2,'parentCoverage':'referenced keys only'}
finally:
    sql(source, 'drop database ' + target)
(here/'p0a-list-product-restore.json').write_text(json.dumps(result,indent=2)+'\n')
print(result)
