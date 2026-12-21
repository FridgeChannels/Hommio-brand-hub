"""Restore list sources and the business operations they identify into a disposable local database."""
from datetime import datetime, timezone
import json
from pathlib import Path
import subprocess
from uuid import uuid4

here = Path(__file__).resolve().parent
prefix = ['docker', '--host', 'unix:///Users/markbai/.colima/h02t/docker.sock', 'exec', '-i', 'supabase_db_h02t-handson']
source = 'postgres'
target = 'p0a_recipe_list_' + uuid4().hex
tables = {'public.hommio_list_item':'id', 'public.hommio_list_operation':'customer_id,sn,operation_id', 'hi.list_delta':'id'}
card = 'DEMO-P0A-INGREDIENT-V2'

def run(args, content=b''):
    return subprocess.run(prefix + args, input=content, capture_output=True, check=True, timeout=60).stdout

def sql(db, statement):
    return run(['psql','-U','supabase_admin','-XqAt','-v','ON_ERROR_STOP=1','-d',db], statement.encode()).decode().strip()

# Only these tables. External triggers, applications, grants and tenant data services stay outside the exercise.
dump = run(['pg_dump','-Fc','-U','supabase_admin','-d',source] + [arg for t in tables for arg in ('-t',t)])
sql(source, 'create database ' + target + ' template template0')
try:
    sql(source, 'revoke connect on database ' + target + ' from public')
    sql(target, 'create schema hi')
    run(['pg_restore','-U','supabase_admin','--exit-on-error','--no-acl','--section=pre-data','--section=data','-d',target],dump)
    local_tables = ','.join("'" + t + "'::regclass" for t in tables)
    constraints = sql(source, f"""select format('alter table %s add constraint %I %s;',conrelid::regclass,conname,pg_get_constraintdef(oid))
        from pg_constraint where conrelid in ({local_tables}) and (contype in ('p','u') or contype='f' and confrelid in ({local_tables}))
        order by case when contype='f' then 1 else 0 end,conname""")
    sql(target,constraints)
    counts = {}
    for table,key in tables.items():
        signature = f"select count(*), md5(string_agg(to_jsonb(t)::text,'' order by {key})) from {table} t"
        copied = sql(target,signature)
        assert copied == sql(source,signature),table
        counts[table] = int(copied.split('|')[0])
    result = sql(target,f"""select jsonb_build_object('sourceCount',count(*),'stillPresent',count(i.id),'removed',count(*) filter(where i.id is null),
        'servingsMatch',bool_and(x->>'selectedServings'='2'),'realChildMatches',bool_and(p.request#>'{{proof,children}}' @> jsonb_build_array(jsonb_build_object('operation_id',d.operation_id,'item_id',d.item_id))))
        from hi.list_delta d cross join lateral jsonb_array_elements(d.recipe_additions_v1) x
        join public.hommio_list_operation p on (p.customer_id,p.sn,p.operation_id)=(d.customer_id,d.sn,d.batch_id)
        left join public.hommio_list_item i on (i.customer_id,i.sn,i.id)=(d.customer_id,d.sn,d.item_id)
        where d.customer_id=9017 and d.sn='{card}'""")
    proof=json.loads(result)
    assert proof=={'sourceCount':2,'stillPresent':1,'removed':1,'servingsMatch':True,'realChildMatches':True}
    summary={'at':datetime.now(timezone.utc).isoformat(),'wholeTableRows':counts,'allFieldsMatched':True,'card':card,'restored':proof,
             'scope':'Three tables; primary, unique and internal foreign keys. External dependencies and whole-app recovery excluded.'}
finally:
    sql(source,'drop database '+target)
(here/'p0a-recipe-list-restore.json').write_text(json.dumps(summary,indent=2)+'\n')
print(summary)
