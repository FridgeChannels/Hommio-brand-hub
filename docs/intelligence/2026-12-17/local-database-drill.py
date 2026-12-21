"""Run additive H02-T tests in a newly created native PG17 sandbox on a private Unix socket."""
import hashlib
import argparse
import json
import os
import re
import subprocess
import sys
import uuid
from pathlib import Path

HERE = Path(__file__).resolve().parent
ref = json.loads((HERE / "local-reference.json").read_text())


shopping_ref = json.loads((HERE/"local-shopping-reference.json").read_text())
ref["tables"] += [shopping_ref,json.loads((HERE/"local-dimension-reference.json").read_text())]


def ident(value):
    return '"' + value.replace('"', '""') + '"'


def legacy():
    # Schema evidence only. Hosted Auth, policies, triggers and legacy RPCs are separate checks.
    sql = ["create schema auth", "create table auth.users(id uuid primary key)"]
    defaults = []
    for t in ref["tables"]:
        name = ident(t["n"])
        fields = []
        for col, typ, nn, identity, generated, default in t["cols"]:
            assert not generated
            field = ident(col) + " " + typ
            if identity:
                field += " generated " + ("always" if identity == "a" else "by default") + " as identity"
            elif default is not None:
                defaults.append((name, ident(col), default))
            if nn:
                field += " not null"
            fields.append(field)
        sql.append(f"create table public.{name} (" + ", ".join(fields) + ")")
    for name, column, default in defaults:
        seq = re.fullmatch(r"nextval\('([a-z_0-9]+)'::regclass\)", default)
        if seq:
            sql.append("create sequence if not exists public."+ident(seq[1]))
        sql.append(f"alter table public.{name} alter column {column} set default {default}")
    for foreign in (False, True):
        for t in ref["tables"]:
            for key, kind, clause in t["cons"] or []:
                if (kind == "f") == foreign:
                    sql.append(f"alter table public.{ident(t['n'])} add constraint {ident(key)} {clause}")
            if not foreign:
                sql.extend(t["idx"] or [])
    for t in ref["tables"]:
        for yes, op in [(t["rls"], "enable"), (t["force_rls"], "force")]:
            if yes:
                sql.append(f"alter table public.{ident(t['n'])} {op} row level security")
    return ";\n".join(sql)+";"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("runtime",type=Path)
    root = parser.parse_args().runtime.resolve()
    if root.parent != Path('/private/tmp') or not root.name.startswith('hommio-hi-pg17.') or root.stat().st_uid != os.getuid():
        sys.exit("only the dedicated user-owned temporary cluster is supported")
    sock = root/"socket"
    env = {"LC_ALL":"C","PATH":"/usr/bin:/bin","PGCONNECT_TIMEOUT":"3"}
    base = [str(root/"binroot/bin/psql"),"-X","-qAt","-v","ON_ERROR_STOP=1","-v","VERBOSITY=verbose","-h",str(sock),"-p","55471"]
    checks = []
    def query(db, sql, role="postgres", error=None):
        if role in ("anon","authenticated","service_role"):
            sql = "set role "+role+";\n"+sql
            role = "authenticator"
        p = subprocess.run(base+["-U",role,"-d",db],input=sql,text=True,env=env,capture_output=True,timeout=40)
        if error:
            if p.returncode and error in p.stderr:
                return error
        elif p.returncode==0:
            return p.stdout.strip()
        raise RuntimeError(f"{db} {role}: {p.stderr[-1600:]}")
    def check(name, actual, expect):
        if actual != expect:
            raise ValueError((name,actual,expect))
        checks.append([name,actual])
    expected_path = str(root/"data")
    check("private data directory and Unix-only transport",query("postgres","select current_setting('data_directory')||'|'||current_setting('listen_addresses')","supabase_admin"),expected_path+"|")
    check("target server version",query("postgres","show server_version","supabase_admin"),ref["pg"])
    run = uuid.uuid4().hex[:10]
    sql = lambda name:(HERE/name).read_text()
    base_schema = sql("candidate-foundation.sql")
    profiles = sql("candidate-profile-membership.sql")
    dispatch = sql("candidate-delivery.sql")
    keys = sql("candidate-public-keys.sql")
    product = sql("candidate-product-scope-post.sql")
    month = subprocess.check_output([sys.executable,str(HERE/"render-fact-partitions.py"),"2026-12"],text=True)
    def tempdb(kind):
        n = f"h02t_{kind}_{run}"
        query("postgres","create database "+n+" owner postgres","supabase_admin")
        query(n,legacy())
        check(kind+" legacy column count",query(n,"select count(*) from information_schema.columns where table_schema='public'"),str(sum(len(t["cols"]) for t in ref['tables'])))
        return n
    empty=tempdb("empty")
    # The SQL source is fed on stdin so each CONCURRENTLY statement is top level.
    query(empty,keys)
    query(empty,base_schema.rstrip().removesuffix("commit;")+"rollback;")
    check("rolled-back install has no hi",query(empty,"select to_regnamespace('hi') is null"),"t")
    query(empty,base_schema + profiles + dispatch + product + month)
    check("fresh install, 58 base tables plus 2 partitions",query(empty,"select count(*) from pg_class where relnamespace='hi'::regnamespace and relkind in ('r','p')"),"60")
    partial=tempdb("partial")
    query(partial,"alter table public.hommio_product add column source_scope_id text")
    check("half-installed incompatible type detected before install",query(partial,"select format_type(atttypid,atttypmod) from pg_attribute where attrelid='public.hommio_product'::regclass and attname='source_scope_id'"),"text")
    check("no private objects after refusing incompatible prerequisite",query(partial,"select to_regnamespace('hi') is null"),"t")
    db=tempdb("stock")
    seed="insert into public.customer(id) values(1),(2); insert into public.hommio_product(customer_id,channel,external_id,title) values(1,'dtc','gid://shopify/Product/1','Fixture vanilla');"
    query(db,seed)
    signature="public.hommio_edit_list(bigint,text,uuid,uuid,text,text,boolean,integer)"
    migration=HERE.parents[2]/"supabase/migrations/20261202140000_hommio_device_sessions.sql"
    fn=re.search(r"create(?: or replace)? function public\.hommio_edit_list\s*\([^;]*?\bas\s+\$\$(.*?)\$\$",migration.read_text(),re.I|re.S)
    check("legacy edit_list matches hosted function body",hashlib.md5(fn[1].strip().encode()).hexdigest(),shopping_ref["edit_md5"])
    query(db,fn[0]+"; revoke all on function "+signature+" from public; grant execute on function "+signature+" to service_role; grant select,insert,update,delete on public.hommio_card,public.hommio_list_item,public.hommio_list_operation,public.hommio_dimension_value to service_role;")
    query(db,"""insert into public."order"(id,order_no,customer_id) values(100,'fixture-order',1);
       insert into public.hommio_box(customer_id,order_id,box_code,capacity) values(1,100,'FIX',10);
       insert into public.hommio_card(customer_id,sn,box_id) select 1,'FIX-CARD',id from public.hommio_box;
       insert into public.hommio_dimension_def(key,label,channels,grain) values('shopping_ingredient','Fixture','{dtc}','sn');""")
    def legacy_edit(target,op,item,action,label,purchased,revision,error=None):
        call=f"select public.hommio_edit_list(1,'FIX-CARD','{op}','{item}','{action}','{label}',{purchased},{revision})"
        return query(target,call,"service_role",error)
    op,item=uuid.uuid4(),uuid.uuid4()
    legacy_edit(db,op,item,"add","Vanilla","false",1)
    # Local pre-upgrade snapshot includes seed rows and the real SQL function.
    conn=["-h",str(sock),"-p","55471","-U","supabase_admin"]
    pre=root/(db+"-before.dump")
    subprocess.run([str(root/"binroot/bin/pg_dump"),*conn,"-Fc","-f",str(pre),db],env=env,check=True)
    query(db,keys)
    query(db,base_schema+profiles+dispatch+product+month)
    legacy_edit(db,op,item,"add","Vanilla","false",1)
    check("replayed pre-upgrade list submission counted once",query(db,"select count(*) from public.hommio_list_operation"),"1")
    check("same operation with changed payload conflicts",legacy_edit(db,op,item,"add","Other","false",1,"40001"),"40001")
    legacy_edit(db,uuid.uuid4(),item,"edit","Vanilla","true",1)
    check("legacy purchased state after upgrade",query(db,"select purchased||'|'||revision from public.hommio_list_item"),"true|2")
    check("old shopping dimension updated",query(db,"select count(*) from public.hommio_dimension_value"),"0")
    rolled="h02t_reupgrade_"+run
    query("postgres","create database "+rolled+" owner postgres","supabase_admin")
    subprocess.run([str(root/"binroot/bin/pg_restore"),*conn,"--exit-on-error","-d",rolled,str(pre)],env=env,check=True)
    check("baseline recovery copy without hi",query(rolled,"select to_regnamespace('hi') is null"),"t")
    check("old purchase state at recovery point",query(rolled,"select purchased||'|'||revision from public.hommio_list_item"),"false|1")
    query(rolled,keys+base_schema+profiles+dispatch+product+month)
    legacy_edit(rolled,op,item,"add","Vanilla","false",1)
    check("re-upgraded recovered DB preserves original idempotent receipt",query(rolled,"select count(*) from public.hommio_list_operation"),"1")
    check("old row after upgrade",query(db,"select title from public.hommio_product where source_scope_id is null"),"Fixture vanilla")
    scope="10000000-0000-0000-0000-000000000001"
    market="20000000-0000-0000-0000-000000000001"
    query(db,f"insert into hi.scope(customer_id,channel,scope_id,provider,account_ref,store_ref,scope_kind,state) values(1,'dtc','{scope}','shopify','account','s','store','active'); insert into hi.scope(customer_id,channel,scope_id,provider,account_ref,store_ref,scope_kind,market,catalog_ref,state) values(1,'dtc','{market}','shopify','account','s','market_catalog','us','catalog','active');")
    check("store FK rejects market",query(db,f"update public.hommio_product set source_scope_id='{market}'",error="23503"),"23503")
    query(db,f"update public.hommio_product set source_scope_id='{scope}'")
    check("scope FK rejects another brand",query(db,f"update public.hommio_product set customer_id=2 where source_scope_id='{scope}'",error="23503"),"23503")
    for role in ["anon","authenticated","service_role"]:
        check(role+" cannot read hi directly",query(db,"select * from hi.scope",role,error="42501"),"42501")
    check("private relations force RLS",query(db,"select count(*) from pg_class where relnamespace='hi'::regnamespace and relkind in ('r','p') and not(relrowsecurity and relforcerowsecurity)"),"0")
    check("all private FK validated",query(db,"select count(*) from pg_constraint k join pg_class t on t.oid=k.conrelid where t.relnamespace='hi'::regnamespace and k.contype='f' and not convalidated"),"0")
    lock = subprocess.Popen(base+["-U","postgres","-d",db],stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True,env=env)
    try:
        lock.stdin.write("begin; select scope_id from hi.scope where scope_kind='store' for update;\n")
        lock.stdin.flush()
        check("first connection locked expected store",lock.stdout.readline().strip(),scope)
        check("second connection observes real lock timeout",query(db,"set lock_timeout='200ms'; update hi.scope set epoch=epoch+1 where scope_kind='store'",error="55P03"),"55P03")
    finally:
        lock.communicate("rollback;\n",timeout=8)
    check("owner can update after unlock",query(db,"update hi.scope set epoch=epoch+1 where scope_kind='store' returning epoch"),"2")
    bindings = {k:str(uuid.uuid4()) for k in ("visitor","permit","receipt","use","meaning","eventdef","job","run","intent")}
    bindings["store"]=scope
    substitutions="".join("\\set "+k+" "+v+"\n" for k,v in bindings.items())
    query(db,substitutions+sql("local-intent-fixture.sql"))
    check("late December action received in January partition",query(db,"select tableoid::regclass from hi.fact"),"hi.fact_202701")
    window = "select count(*) from hi.interpretation where effective_at <= t and available_at <= t and t < valid_until"
    for moment, expected in [("00:00:30","0"),("00:02:00","1"),("00:05:00","0")]:
        read = window.replace("where","cross join (select '2027-01-01 "+moment+"Z'::timestamptz as t) test where")
        check("intent eligible at "+moment,query(db,read),expected)
    check("synthetic question left long-term selections empty",query(db,"select count(*) from hi.profile_selection"),"0")
    query(db,"create schema extensions")
    query(db,'create extension vector schema public; create extension pgcrypto schema extensions; create extension "uuid-ossp" schema extensions; create extension pg_stat_statements schema extensions;',"supabase_admin")
    check("observed extension placement and versions",query(db,"select string_agg(n.nspname||'.'||extname||'='||extversion,',' order by extname) from pg_extension e join pg_namespace n on n.oid=e.extnamespace"),"extensions.pg_stat_statements=1.11,extensions.pgcrypto=1.3,pg_catalog.plpgsql=1.0,extensions.uuid-ossp=1.1,public.vector=0.8.0")
    check("UTC session",query(db,"show timezone"),"UTC")
    check("digest and UUID functions",query(db,"select length(extensions.digest('test','sha256'))||'|'||(extensions.uuid_generate_v4() is not null)"),"32|true")
    check("HNSW top-1 on a private temporary fixture",query(db,"create temp table vectors(n text,x vector(3)); insert into vectors values ('vanilla','[1,0,0]'),('other','[0,1,0]'); create index on vectors using hnsw(x vector_cosine_ops); set enable_seqscan=off; select n from vectors order by x <=> '[1,0,0]'::vector limit 1"),"vanilla")
    check("pgvector version",query(db,"select extversion from pg_extension where extname='vector'"),ref["extensions"]["vector"])
    check("exact cosine nearest",query(db,"set search_path=public,extensions; select n from (values ('vanilla','[1,0]'::vector),('other','[0,1]'::vector)) v(n,x) order by x <=> '[1,0]'::vector limit 1"),"vanilla")
    # Preserve post-upgrade stock and private data in a local backup, restore to another fresh DB.
    backup=root/(db+".dump")
    conn=["-h",str(sock),"-p","55471","-U","supabase_admin"]
    subprocess.run([str(root/"binroot/bin/pg_dump"),*conn,"-Fc","-f",str(backup),db],env=env,check=True)
    restored="h02t_restore_"+run
    query("postgres","create database "+restored+" owner postgres","supabase_admin")
    subprocess.run([str(root/"binroot/bin/pg_restore"),*conn,"--exit-on-error","-d",restored,str(backup)],env=env,check=True)
    check("restored stock and private scope",query(restored,"select title||'|'||s.epoch from public.hommio_product p join hi.scope s on s.scope_id=p.source_scope_id"),"Fixture vanilla|2")
    report={"source":"local native PostgreSQL / synthetic only","runtime":str(root),"database":db,"checks":checks,"time":query(db,"select clock_timestamp()"),"roles":query(db,"select rolname||'|'||rolsuper||'|'||rolbypassrls||'|'||rolinherit from pg_roles where rolname in ('postgres','supabase_admin','anon','authenticated','authenticator','service_role') order by rolname"),"extensions":query(db,"select extname||'='||extversion from pg_extension order by extname")}
    (HERE/"local-drill-result.json").write_text(json.dumps(report,ensure_ascii=False,indent=2)+"\n")
    print(db,len(checks),"checks passed")


if __name__=="__main__":
    main()
