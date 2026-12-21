"""Restore the six private source, mapping and evidence tables. Outside parents are key-only."""
from collections import defaultdict
from datetime import datetime, timezone
from pathlib import Path
from uuid import uuid4
import json
import subprocess

here = Path(__file__).resolve().parent
prefix = ['docker','--host','unix:///Users/markbai/.colima/h02t/docker.sock','exec','-i','supabase_db_h02t-handson']
tables = ['survey_form_version','survey_submission_form','survey_answer_source','question_map','evidence','survey_proof']
source, target = 'postgres', 'p0a_survey_claim_' + uuid4().hex
def run(args, data=b''):
    cmd=subprocess.run(prefix+args,input=data,capture_output=True,timeout=90)
    if cmd.returncode: raise RuntimeError(cmd.stderr.decode(errors='replace')[:1200])
    return cmd.stdout
def sql(db, text):
    return run(['psql','-U','supabase_admin','-d',db,'-XqAt','-v','ON_ERROR_STOP=1'],text.encode()).decode().strip()
def ident(name):
    return '"' + name.replace('"','""') + '"'

selected=','.join("'hi."+name+"'::regclass" for name in tables)
keys=json.loads(sql(source,f"""select json_agg(row_to_json(t)) from (
select src.relname as child, dst.relname as parent,
 array(select attname from unnest(c.conkey) with ordinality k(i,p) join pg_attribute a on (a.attrelid,a.attnum)=(src.oid,k.i) order by k.p) as local,
 array(select attname from unnest(c.confkey) with ordinality k(i,p) join pg_attribute a on (a.attrelid,a.attnum)=(dst.oid,k.i) order by k.p) as remote
 from pg_constraint c join pg_class src on src.oid=c.conrelid join pg_class dst on dst.oid=c.confrelid
 where c.contype='f' and c.conrelid in ({selected}) and c.confrelid not in ({selected})
 and dst.relnamespace='hi'::regnamespace) t"""))
parents=defaultdict(list)
for fk in keys: parents[fk['parent']].append(fk)
archive=run(['pg_dump','-Fc','-U','supabase_admin','-d',source]+[arg for t in tables for arg in ('-t','hi.'+t)])
sql(source,'create database '+target+' template template0')
try:
    sql(source,'revoke connect on database '+target+' from public')
    sql(target,"create schema hi")

    for parent,fks in parents.items():
        table='hi.'+ident(parent)
        cols=sorted({col for fk in fks for col in fk['remote']})
        types=json.loads(sql(source,"select json_object_agg(attname,format_type(atttypid,atttypmod)) from pg_attribute where attrelid='"+table+"'::regclass and attnum>0 and not attisdropped"))
        fields=', '.join(ident(c)+' '+types[c] for c in cols)
        unique=['unique ('+','.join(map(ident,combo))+')' for combo in sorted({tuple(fk['remote']) for fk in fks})]
        sql(target,'create table '+table+' ('+fields+', '+', '.join(unique)+')')
        conditions=['exists(select from hi.'+ident(fk['child'])+' c where '+ ' and '.join('p.'+ident(a)+' = c.'+ident(b) for a,b in zip(fk['remote'],fk['local']))+')' for fk in fks]
        rows=sql(source,"select format('insert into "+table+" values ("+','.join(['%L']*len(cols))+");',"+','.join('p.'+ident(c) for c in cols)+') from '+table+' p where '+' or '.join(conditions))
        if rows: sql(target,rows)
    restore=['pg_restore','-U','supabase_admin','--exit-on-error','-d',target]
    for section in ['pre-data','data']: run(restore+['--section='+section],archive)
    functions=sql(source,f"select distinct pg_get_functiondef(tgfoid)||';' from pg_trigger where not tgisinternal and tgrelid in ({selected})")
    sql(target,"set check_function_bodies=off;"+functions)
    run(restore+['--section=post-data'],archive)
    counts={}
    for t in tables:
        table='hi.'+ident(t)
        signature="select count(*),md5(string_agg(to_jsonb(r)::text,'' order by to_jsonb(r)::text)) from "+table+' r'
        before,after=sql(source,signature),sql(target,signature)
        assert before==after and int(after.split('|')[0])>0,t
        counts[t]=int(after.split('|')[0])
    proof="""select jsonb_agg(v.value_json order by v.available_at) from hi.survey_proof p join hi.evidence v on v.id=p.evidence_id
      join hi.question_map m on m.id=p.map_id join hi.survey_answer_source a on (a.receipt_id,a.response_id,a.source_digest)=(p.receipt_id,p.response_id,p.source_digest)
      join hi.survey_submission_form b on (b.customer_id,b.channel,b.submission_id,b.form_version)=(a.customer_id,a.channel,a.submission_id,a.form_version)
      where a.response_id='c49d8e88-3224-44a8-85b2-f3afa7d27b7a' and a.choices=array['Vanilla']"""
    assert json.loads(sql(target,proof))==['vanilla','vanilla_flavor']
    assert sql(target,f"select bool_and(relrowsecurity and relforcerowsecurity and not has_table_privilege('authenticated',oid,'select') and not has_table_privilege('anon',oid,'select')) from pg_class where oid in ({selected})")=='t'
    constraints=sql(target,f"select count(*),bool_and(convalidated) from pg_constraint where conrelid in ({selected}) and contype='f'").split('|')
    assert constraints[1]=='t'
    report={'at':datetime.now(timezone.utc).isoformat(),'rows':counts,'matchingAllRowFields':True,'validatedForeignKeys':int(constraints[0]),'forcedRls':True,'externalParentKeysOnly':sorted(parents),'restoredVersions':2}
finally:
    sql(source,'drop database '+target)
(here/'p0a-survey-declaration-restore.json').write_text(json.dumps(report,indent=2)+'\n')
print(report)
