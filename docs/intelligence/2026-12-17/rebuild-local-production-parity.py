"""Reconstruct the audited objects on a fresh, synthetic, Unix-only test database."""
import json
import runpy
import uuid
from pathlib import Path

here = Path(__file__).resolve().parent
lab = runpy.run_path(str(here / "local-list-setup.py"))
root, query = lab["root"], lab["query"]
seed = (root / "exit-enriched-db").read_text().strip()
lab["require_local"](seed)
db = "h02t_exit_" + uuid.uuid4().hex[:10]
query(seed, "create database " + db + " template " + seed)
lab["require_local"](db)

snapshot = json.loads((here / "production-catalog-20261218.json").read_text())
dependencies = json.loads((here / "production-order-dependencies.json").read_text())
catalog_sql = (here / "exit-legacy-source-read.sql").read_text().replace("SET LOCAL search_path = pg_catalog;", "SET LOCAL search_path = public;")
def inventory():
    return {row["object"]:row for row in map(json.loads,query(db,catalog_sql).splitlines())}

before = inventory()
assert before["shop_order"]["definition"] is None
assert before["payment_shop_order_id_fkey"]["definition"] is None
def ident(value):
    return '"' + value.replace('"','""') + '"'

ddl = ["set local search_path=public", "create type provider_type as enum ('realtime_shopify','code_pool')",
       "create sequence public.user_id_seq1"]
# These dependency functions are used only inside this local database.
for entry in dependencies["functions"]:
    ddl.append(entry["definition"])
for item in snapshot["definitions"]:
    if item["kind"] == "trigger":
        target=item["definition"]
        ddl.append(target["function"])
        signature=target["function"].split("FUNCTION ")[1].split("()")[0]+"()"
        ddl.append("alter function "+signature+" owner to postgres")
        ddl.append("revoke all on function "+signature+" from public, anon, authenticated, service_role")
        for grant in target["function_acl"]:
            role=grant.split("=")[0]
            ddl.append("grant execute on function "+signature+" to "+(ident(role) if role else "PUBLIC"))
def policy(table, p):
    roles=", ".join("PUBLIC" if r=="public" else ident(r) for r in p["roles"])
    stmt=f'create policy {ident(p["policyname"])} on public.{ident(table)} as {p["permissive"]} for {p["cmd"]} to {roles}'
    if p["qual"]: stmt+=" using ("+p["qual"]+")"
    if p["with_check"]: stmt+=" with check ("+p["with_check"]+")"
    return stmt

parents=[dependencies["batch"]]+[r for r in snapshot["definitions"] if r["kind"]=="parent"]
for row in parents:
    obj=row["table"]; tbl="public."+ident(obj); d=row["definition"]; definitions=[]
    for field in d["columns"]:
        col=ident(field["name"])+" "+field["type"]
        if field["identity"]: col+=" generated "+("always" if field["identity"]=="a" else "by default")+" as identity"
        if field["default"] is not None: col+=" default "+field["default"]
        if field["not_null"]: col+=" not null"
        definitions.append(col)
    ddl.append("create table "+tbl+" ("+", ".join(definitions)+")")
    ddl.append("alter table "+tbl+" owner to "+ident(d["owner"]))
    for name,definition in d["constraints"].items():
        ddl.append("alter table "+tbl+" add constraint "+ident(name)+" "+definition)
    for index in d["indexes"]:
        if not index.startswith("CREATE UNIQUE INDEX "): ddl.append(index)
    for trigger in d["triggers"] or []: ddl.append(trigger)
    for rule in d["policies"] or []: ddl.append(policy(obj,rule))
    if d["rls"]: ddl.append("alter table "+tbl+" enable row level security")
    if d["force_rls"]: ddl.append("alter table "+tbl+" force row level security")
    for grant in d["acl"]:
        role,rights=grant.split("=")
        # These four catalog entries are all full relation grants; fail on drift.
        assert rights=="arwdDxtm/postgres", (obj,role,rights)
        ddl.append("grant all on table "+tbl+" to "+ident(role))
for row in snapshot["definitions"]:
    if row["kind"]=="policy": ddl.append(policy(row["table"],row["definition"]))
    if row["kind"]=="trigger": ddl.append(row["definition"]["ddl"])
    if row["kind"]=="foreign_key":
        ddl.append("alter table public."+ident(row["table"])+" add constraint "+ident(row["object"])+" "+row["definition"])
query(db,"begin;\n"+";\n".join(ddl)+";\ncommit;")
actual=inventory()
# ACL entries are unordered grants. Compare complete entries including grantor.
for row in [*actual.values(), *snapshot["definitions"]]:
    if row["kind"]=="trigger": row["definition"]["function_acl"].sort()
differences = {r["object"]:[k for k in r if actual[r["object"]][k]!=r[k]] for r in snapshot["definitions"] if actual[r["object"]]!=r}
if differences:
    for r in snapshot["definitions"]:
        if r["object"] in differences:
            a=actual[r["object"]]["definition"];b=r["definition"]
            if isinstance(a,dict): print(r["object"],[k for k in a if a[k]!=b[k]])
    raise ValueError(differences)
(root/"exit-production-parity-db").write_text(db)
result={"synthetic_database":db,"before_present":sum(x["definition"] is not None for x in before.values()),
        "after_equal_to_production":len(actual),"objects":sorted(actual),"matches_include":["definition","RLS flag","function owner and ACL where captured"]}
(here/"local-production-parity.json").write_text(json.dumps(result,indent=2)+"\n")
print(db,len(actual),"definitions matched")
