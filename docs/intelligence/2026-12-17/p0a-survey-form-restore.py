"""Restore the two survey form archive tables in a new, private local database."""
from datetime import datetime, timezone
from pathlib import Path
from uuid import uuid4
import json
import subprocess

here = Path(__file__).resolve().parent
prefix = ['docker', '--host', 'unix:///Users/markbai/.colima/h02t/docker.sock',
          'exec', '-i', 'supabase_db_h02t-handson']
source = 'postgres'
target = 'p0a_survey_forms_' + uuid4().hex
tables = ['hi.survey_form_version', 'hi.survey_submission_form']


def run(command, payload=b''):
    return subprocess.run(prefix + command, input=payload, capture_output=True,
                          check=True, timeout=60).stdout


def sql(db, query):
    return run(['psql', '-U', 'supabase_admin', '-d', db, '-XqAt', '-v', 'ON_ERROR_STOP=1'],
               query.encode()).decode().strip()


archive = run(['pg_dump', '-U', 'supabase_admin', '-d', source, '-Fc', '-t', tables[0], '-t', tables[1]])
sql(source, 'create database ' + target + ' template template0')
try:
    sql(source, 'revoke connect on database ' + target + ' from public')
    sql(target, 'create schema hi')
    run(['pg_restore','-U','supabase_admin','--exit-on-error','-d',target],archive)
    counts = {}
    for table in tables:
        signature = "select count(*),md5(string_agg(to_jsonb(r)::text,'' order by to_jsonb(r)::text)) from "+table+" r"
        restored = sql(target,signature)
        assert restored == sql(source,signature)
        counts[table] = int(restored.split('|')[0])
        assert counts[table] > 0
        assert sql(target,"select relrowsecurity and relforcerowsecurity and not has_table_privilege('anon',oid,'select') and not has_table_privilege('authenticated',oid,'select') and not has_table_privilege('service_role',oid,'select') from pg_class where oid='"+table+"'::regclass") == 't'
    assert sql(target,"select count(*) from pg_constraint where conrelid='hi.survey_submission_form'::regclass and contype='f' and convalidated") == '1'
    result = {'at':datetime.now(timezone.utc).isoformat(),'rows':counts,'allRowFieldsEqual':True,'forcedRls':True,'validatedForeignKeys':1,'scope':'two archive tables only'}
finally:
    sql(source, 'drop database ' + target)
(here/'p0a-survey-form-restore.json').write_text(json.dumps(result,indent=2)+'\n')
print(result)
