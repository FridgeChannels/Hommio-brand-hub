"""Prepare a separate synthetic household for the H02-T two-browser check."""
import hashlib
import json
import re
import subprocess
import uuid
from pathlib import Path

here = Path(__file__).resolve().parent
repo = here.parents[2]
baseline = json.loads((here / "local-drill-result.json").read_text())
root = Path(baseline["runtime"]).resolve()
stock = baseline["database"]
assert root.parent == Path("/private/tmp") and root.name.startswith("hommio-hi-pg17.")
assert re.fullmatch(r"h02t_stock_[0-9a-f]{10}", stock)
bin_dir = root / "binroot/bin"
conn = ["-h", str(root / "socket"), "-p", "55471", "-U", "supabase_admin"]
env = {"LC_ALL": "C", "PATH": "/usr/bin:/bin", "PGCONNECT_TIMEOUT": "3"}


def sql(db, statement):
    return subprocess.run([str(bin_dir / "psql"), "-XqAt", "-v", "ON_ERROR_STOP=1", *conn, "-d", db],
                          input=statement, text=True, capture_output=True, env=env)


def query(db, statement):
    result = sql(db, statement)
    if result.returncode:
        raise RuntimeError(result.stderr[:900])
    return result.stdout.strip()


def require_local(db):
    assert query(db, "select current_setting('data_directory')||'|'||current_setting('listen_addresses')") == str(root / "data") + "|"


def main():
    require_local(stock)
    patch = (here / "local-list-conflict.sql").read_text()
    current = query(stock, "select md5(prosrc) from pg_proc where oid='public.hommio_edit_list(bigint,text,uuid,uuid,text,text,boolean,integer)'::regprocedure")
    fixed_body = re.search(r"as \$\$(.*?)\$\$;",patch,re.S)[1]
    original_body = fixed_body.replace("'PT409'", "'40001'")
    assert hashlib.md5(original_body.strip().encode()).hexdigest() == json.loads((here/"local-shopping-reference.json").read_text())["edit_md5"]
    assert current in {hashlib.md5(body.encode()).hexdigest() for body in (original_body, fixed_body)}
    query(stock, patch)
    marker = root / "shared-list-test-v2-db"
    if marker.exists():
        db = marker.read_text().strip()
        assert re.fullmatch(r"h02t_share_[0-9a-f]{10}", db)
    else:
        db = "h02t_share_" + uuid.uuid4().hex[:10]
        query(stock, "create database " + db)
        subprocess.run([str(bin_dir/"pg_restore"), *conn, "--exit-on-error", "-d", db, str(root/(stock+".dump"))], check=True, env=env)
        marker.write_text(db)
    require_local(db)
    query(db, patch)
    if query(db, "select count(*) from public.hommio_card where sn='SHARED-LOCAL'") == "1":
        print(db, "already prepared")
        return

    # Recreate the dependency columns from the saved catalog, no customer rows from any provider.
    catalog = {t["n"]: t for t in map(json.loads, (here.parent/"2026-12-16/catalog.jsonl").read_text().splitlines())}
    functions = {}
    for path in sorted((repo/"supabase/migrations").glob("*.sql")):
        statements = re.compile(r"^create (?:or replace )?function public\.(\w+)\s*\([^;]*?\bas\s+\$\$(.*?)\$\$\s*;|^alter function public\.(\w+)\s*\([^;]*?\)\s+rename to (\w+)\s*;", re.M|re.S|re.I)
        for match in statements.finditer(path.read_text()):
            if match[1]:
                functions[match[1]] = match[0]
            elif match[3] in functions:
                old, new = match[3], match[4]
                functions[new] = re.sub(r"(function public\.)"+old+r"\b",r"\g<1>"+new,functions[old],count=1,flags=re.I)
    required = set()
    def need(name):
        if name in required:
            return
        required.add(name)
        for dep in re.findall(r"public\.(\w+)\s*\(", functions[name]):
            if dep in functions and dep != name:
                need(dep)
    for name in ["hommio_card_context","hommio_card_program_context","hommio_card_shopping_list","hommio_for_you_presentation",
                 "hommio_sn_catalog","hommio_record_card_open","hommio_recipe_library","hommio_banner_audience_estimate","hommio_sn_audience_batches","hommio_banner_audience_options","hommio_refresh_banner_audience_snapshot"]:
        need(name)
    sources = [functions[n] for n in sorted(required)]
    tables = {n for source in sources for n in re.findall(r"public\.(\w+)",source) if n in catalog}
    existing = set(query(db, "select tablename from pg_tables where schemaname='public'").splitlines())
    ddl = []
    for name in sorted(tables-existing):
        t = catalog[name]
        fields = [re.sub(r' IDENTITY ([ad])', lambda m: " generated "+("always" if m[1]=="a" else "by default")+" as identity",c) for c in t["cols"]]
        fields = ["\""+c.split(" ",1)[0]+"\" "+c.split(" ",1)[1] for c in fields]
        for key in t['constraints']:
            if ' PRIMARY KEY ' in key or ' UNIQUE ' in key:
                fields.append('constraint '+key)
        ddl.append("create table public."+name+"("+",".join(fields)+")")
        if t['r']:
            ddl.append("alter table public."+name+" enable row level security")
        ddl.append("revoke all on public."+name+" from public,anon,authenticated")
    for name in sorted(tables):
        ddl.append("grant select on public."+name+" to service_role")
    ddl.extend(["grant insert,update on public.hommio_banner_audience_request to service_role",
                "grant insert,update on public.hommio_event to service_role",
                "set local check_function_bodies=false"])
    for stmt in sources:
        ddl.append(stmt)
    for n in sorted(required):
        ddl.append(f"revoke all on function public.{n} from public,anon,authenticated")
        ddl.append(f"grant execute on function public.{n} to service_role")
    ddl.append("""
        insert into auth.users values ('00000000-0000-4000-8000-000000000111'),('00000000-0000-4000-8000-000000000222');
        update public.customer set auth_user_id='00000000-0000-4000-8000-000000000111',status=1,nickname='Local Kitchen' where id=1;
        update public.customer set auth_user_id='00000000-0000-4000-8000-000000000222',status=1,nickname='Other Kitchen' where id=2;
        insert into public.hommio_order_channel(order_id,customer_id,channel) values(100,1,'dtc');
        insert into public.magnet(id,sn,customer_id,magnet_config_cta_id) values(991,'SHARED-LOCAL',1,1);
        insert into public.hommio_card(customer_id,sn,magnet_id,box_id) select 1,'SHARED-LOCAL',991,id from public.hommio_box where customer_id=1;
        insert into public.hommio_card_import(customer_id,box_id,source_ref,serials) select 1,box_id,'local-fixture',array[sn] from public.hommio_card where sn='SHARED-LOCAL';
        insert into public.hommio_dimension_def(key,label,channels,grain) values('shopping_list_interest','Shopping List Interest','{dtc,amazon}','sn');
        insert into public.hommio_recipe(id,owner,title,body) values ('00000000-0000-4000-8000-000000000555','brand','Local cold brew recipe','Test recipe');
        insert into public.hommio_recipe_channel(customer_id,channel,recipe_id,enabled) values (1,'dtc','00000000-0000-4000-8000-000000000555',true);
        insert into public.hommio_recipe_ingredient(recipe_id,name,position) values ('00000000-0000-4000-8000-000000000555','Cold Brew',1);
        insert into public.hommio_sn_dimension(key,position,multiple,source) values('shopping_list_interest',1,true,'Current shopping list');
        insert into public.hommio_list_item(id,customer_id,sn,label) values ('00000000-0000-4000-8000-000000000333',1,'SHARED-LOCAL','Note paper');
        notify pgrst,'reload schema'
    """)
    query(db, "begin;\n"+";\n".join(ddl)+";\ncommit;")
    print(db, len(tables), "public read dependencies;",len(required), "repository RPC definitions")


if __name__ == "__main__":
    main()
