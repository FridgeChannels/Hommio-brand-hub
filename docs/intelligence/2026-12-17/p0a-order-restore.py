"""Restore the local order domain's actual structures and synthetic rows, without copying other business data."""
import json,re,subprocess,uuid
from datetime import datetime,timezone
from pathlib import Path

here=Path(__file__).resolve().parent
target='p0a_order_'+uuid.uuid4().hex[:12]
source='postgres'
def command(argv,data=b''):
    proc=subprocess.run(['docker','--host','unix:///Users/markbai/.colima/h02t/docker.sock','exec','-i','supabase_db_h02t-handson',*argv],
                        input=data,capture_output=True,timeout=90)
    if proc.returncode:raise RuntimeError(proc.stderr.decode()[:1500])
    return proc.stdout
def sql(db,q):return command(['psql','-XqAt','-v','ON_ERROR_STOP=1','-U','supabase_admin','-d',db],q.encode())
def value(db,q):return sql(db,q).decode().strip()
def quote(name):
    return '"'+name.replace('"','""')+'"'
sc="scope_id='81196562-ac21-40b1-a328-ab0d48025405' and customer_id=9017"
pid="id='90170000-0000-4000-8000-000000008801'"
rids="select id from hi.receipt where "+sc+" and source_kind='shop_order_state'"
selection={
 'scope':sc, 'connection':sc+" and platform='shopify'",
 'capability':sc+" and capability in ('order_reporting_demo','order_profile_demo')",
 'definition':sc+" and namespace='shopify.order'",'subject':sc+' and '+pid,
 'permission':sc+" and purpose='order_profile' and subject_"+pid,
 'external_identity':sc+" and provider='shopify' and person_"+pid,
 'tombstone':sc+" and purpose in ('order_profile','order_reporting')",
 'receipt':sc+" and source_kind='shop_order_state'",
 'fact':sc+" and receipt_id in ("+rids+")",'shop_order_amount':sc+" and receipt_id in ("+rids+")"}
included=['hi.'+n for n in selection]
tables=included+value(source,"select relid::regclass::text from pg_partition_tree('hi.fact') where level>0;").splitlines()
names=','.join("'"+t+"'::regclass" for t in tables)
# Outside this domain, recreate just the referenced unique key columns from the actual catalog.
parents=json.loads(value(source,f"""select coalesce(jsonb_agg(x),'[]') from (select distinct n.nspname as schema,c.relname as name,
 (select jsonb_agg(jsonb_build_array(a.attname,format_type(a.atttypid,a.atttypmod)) order by u.i) from unnest(k.confkey)
 with ordinality u(num,i) join pg_attribute a on a.attrelid=k.confrelid and a.attnum=u.num) as cols from pg_constraint k
 join pg_class c on c.oid=k.confrelid join pg_namespace n on n.oid=c.relnamespace
 where k.contype='f' and k.conrelid in ({names}) and k.confrelid not in ({names})) x;"""))
deps={}
for parent in parents:
    cols,keys=deps.setdefault(quote(parent['schema'])+'.'+quote(parent['name']),({},set()))
    parts=[]
    for name,typ in parent['cols']:
        cols[quote(name)]=typ;parts.append(quote(name))
    keys.add(tuple(parts))
schema=command(['pg_dump','--schema-only','-Fc','-U','supabase_admin','-d',source]+[a for t in tables for a in ['-t',t]])
def signature(db,table,where):
    return json.loads(value(db,f"select jsonb_build_array(count(*),md5(coalesce(string_agg(h,'' order by h),''))) from (select md5(to_jsonb(t)::text) h from hi.{table} t where {where}) x;"))
assert re.fullmatch('p0a_order_[a-f0-9]{12}',target)
sql(source,'create database '+target+' template template0;')
try:
    sql(source,'revoke connect on database '+target+' from public;')
    sql(target,'create schema hi;create schema extensions; create extension pgcrypto with schema extensions;')
    for name,(cols,keys) in deps.items():
        sql(target,'create table '+name+'('+','.join([k+' '+t for k,t in cols.items()]+['unique('+','.join(key)+')' for key in sorted(keys)])+');')
    sql(target,'insert into public.customer(id) values(9017);')
    command(['pg_restore','--exit-on-error','-U','supabase_admin','-d',target],schema)
    result={'at':datetime.now(timezone.utc).isoformat(),'matchedTables':{},'parentKeyOnly':sorted(deps),'checks':{}}
    for table,where in selection.items():
        name='hi.'+table
        rows=sql(source,f'copy (select * from {name} where {where}) to stdout;')
        command(['psql','-XqAt','-v','ON_ERROR_STOP=1','-U','supabase_admin','-d',target,'-c',f'copy {name} from stdin'],rows)
        observed=signature(target,table,where)
        assert observed==signature(source,table,where),(table,observed)
        result['matchedTables'][name]=observed
    for script in ['p0a-order-report.sql','p0a-person-order.sql','p0a-order-amounts.sql']:
        sql(target,(here/script).read_text())
    for label,query in {
      'store':"public.hommio_shop_order_report(9017,'hommio-p0a-demo.myshopify.com',null)",
      'person':"public.hommio_person_order_report(9017,'hommio-p0a-demo.myshopify.com','90170000-0000-4000-8000-000000008801',null)",
      'amount':"public.hommio_order_amount_detail(9017,'hommio-p0a-demo.myshopify.com','74001709')",
    }.items():
        q='select '+query+';'
        actual=json.loads(value(target,q))
        assert actual==json.loads(value(source,q)) and actual['coverage']=='observed'
        result['checks'][label]=actual
    for script in ['p0a-order-report-check.sql','p0a-order-window-check.sql','p0a-person-order-check.sql','p0a-order-amount-check.sql']:
        sql(target,(here/script).read_text())
        result['checks'][script]='passed'
finally:
    sql(source,'drop database '+target+';')
result['temporaryDatabaseRemoved']=value(source,"select count(*) from pg_database where datname='"+target+"';")=='0'
(here/'p0a-order-restore-result.json').write_text(json.dumps(result,indent=2)+'\n')
print('Restored',len(selection),'tables; matched store, person and amounts; 4 rollback suites passed')
