"""Verify the recovered legacy DDL and publish a schema-only copy of the isolated lab."""
import hashlib
import importlib.util
import json
import os
import re
import subprocess
import tempfile
import uuid
from pathlib import Path

here = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("lab", here / "local-list-setup.py")
lab = importlib.util.module_from_spec(spec)
spec.loader.exec_module(lab)
base = json.loads((here / "exit-local-upgrade-result.json").read_text())["variants"]["installed"]["db"]
assert re.fullmatch(r"h02t_exit_[a-f0-9]{10}", base)
lab.require_local(base)
folder = lab.repo.parent
output = folder / "HOMMIO-Phase0-LOCAL-schema-only.sql"
baseline = "exit_fixture_empty_hommio_visible_community_post"
dump_args = ["--schema-only", "--exclude-table=public." + baseline]
report = {"sourceDatabase": base, "file": output.name, "scope": "isolated local reconstruction"}
ddl = (here / "exit-local-legacy-supplement.sql").read_text()

def fresh(template):
    name = "h02t_schema_" + uuid.uuid4().hex[:10]
    lab.query(base, "create database " + name + " template " + template)
    lab.require_local(name)
    return name

def facts(db, sql):
    return dict(line.split("|", 1) for line in lab.query(db, sql).splitlines())

def check(db, sql, expected):
    actual = facts(db, sql)
    if actual != expected:
        raise ValueError((db, expected, actual))
    return actual

def dump(db):
    return subprocess.check_output([str(lab.bin_dir / "pg_dump"), *lab.conn, "-d", db, *dump_args],
                                   env=lab.env, timeout=180)

# Two red observations on the existing synthetic baseline. All fixture transactions roll back.
roles = """
begin;
insert into legal_document(path,title,body_md) values ('/h02t-schema-export','Local','Local');
insert into magnet_pricing_plan(code,name,plan_type,min_quantity)
values ('h02t-schema-export','Local','custom',1);
set local role anon;
select 'anon_legal',count(*) from legal_document where path='/h02t-schema-export';
select 'anon_pricing',count(*) from magnet_pricing_plan where code='h02t-schema-export';
reset role;
set local role authenticated;
select 'authenticated_legal',count(*) from legal_document where path='/h02t-schema-export';
select 'authenticated_pricing',count(*) from magnet_pricing_plan where code='h02t-schema-export';
rollback;
"""
addresses = """
begin;
insert into customer(id) values (-840201),(-840202);
insert into shipping_address(id, customer_id, first_name,last_name,phone,street,city,state,
   zipcode,country,formatted_address,is_default,updated_at)
select k,c,'A','B','000','Lab','City','ST','00000','US','Lab',true,'2000-01-01'::timestamptz
from (values(-840211,-840201),(-840212,-840202),(-840213,-840201)) s(k,c) order by k desc;
select 'defaults_same_customer',count(*) from shipping_address where customer_id=-840201 and is_default;
select 'other_customer_default',count(*) from shipping_address where customer_id=-840202 and is_default;
update shipping_address set street='Lab 2' where id=-840213;
select 'updated_clock',(updated_at=current_timestamp)::int from shipping_address where id=-840213;
update shipping_address set is_default=true where id=-840211;
select 'selected_default',array_agg(id order by id)::text from shipping_address where customer_id=-840201 and is_default;
rollback;
"""
fk = """
begin;
insert into customer(id) values(-840201);
insert into campaign(id,customer_id,campaign_key,name,coupon_ladder_json,point_economy_json)
values('00000000-0000-4000-8000-000000840201',-840201,'local-export','Local','{}','{}');
insert into event_log(campaign_id,event_type) values('00000000-0000-4000-8000-000000840201','local-export');
insert into public."user"(id) values(-840201),(-840202);
insert into user_action_log(id,user_id,action_type) values(-840201,-840201,'local-export');
insert into user_chat_log(id,user_id,magnet_id,question,answer) values(-840201,-840202,1,'local','local');
delete from public."user" where id=-840201;
select 'action_log_survives_detached',count(*) from user_action_log where id=-840201 and user_id is null;
do $$ begin
    begin
        delete from public."user" where id=-840202;
        raise exception 'chat parent deletion should have been rejected';
    exception when foreign_key_violation then null; end;
    begin
        delete from campaign where id='00000000-0000-4000-8000-000000840201';
        raise exception 'campaign deletion should have been rejected';
    exception when foreign_key_violation then null; end;
end $$;
select 'chat_parent_preserved',count(*) from public."user" where id=-840202;
select 'referenced_campaign_preserved',count(*) from campaign where customer_id=-840201;
rollback;
"""
role_red = {"anon_legal":"0","anon_pricing":"1","authenticated_legal":"0","authenticated_pricing":"1"}
role_green = dict(role_red, anon_legal="1")
address_red = {"defaults_same_customer":"2","other_customer_default":"1","updated_clock":"0",
               "selected_default":"{-840213,-840211}"}
address_green = dict(address_red, defaults_same_customer="1", updated_clock="1", selected_default="{-840211}")
fk_green = {"action_log_survives_detached":"1","chat_parent_preserved":"1","referenced_campaign_preserved":"1"}
inventory = """
select n.nspname||'.'||c.relname,c.relkind::text||'/'||c.relrowsecurity||'/'||c.relforcerowsecurity
from pg_class c join pg_namespace n on n.oid=c.relnamespace
where n.nspname in ('auth','public','hi') and c.relkind in ('r','p','v','S') and
(n.nspname,c.relname) <> ('public','exit_fixture_empty_hommio_visible_community_post') order by 1
"""
metadata = """
select 'policy/'||tablename||'/'||policyname, concat_ws('/',permissive, roles::text,cmd,qual,with_check)
from pg_policies where schemaname='public' and tablename in ('legal_document','magnet_pricing_plan','campaign')
union all
select 'trigger/'||tgname,pg_get_triggerdef(t.oid)||'/'||md5(p.prosrc)||'/'||t.tgenabled::text
from pg_trigger t join pg_proc p on p.oid=t.tgfoid
where tgrelid='public.shipping_address'::regclass and not tgisinternal
union all
select 'fk/'||conname,pg_get_constraintdef(oid) from pg_constraint
where conname in ('fk_user_action_log_user','user_chat_log_user_id_fkey','event_log_campaign_id_fkey')
order by 1
"""
source = fresh(base)
report["before"] = {"roles": check(source, roles, role_red), "addresses": check(source, addresses, address_red)}
lab.query(source, "begin;\n" + ddl + "\ncommit;")
report["database"] = source

def verify(db):
    return {"roles":check(db,roles,role_green), "addresses":check(db,addresses,address_green),
            "foreignKeys":check(db,fk,fk_green), "definitions":facts(db, metadata)}

report["installed"] = verify(source)
relations = facts(source, inventory)
data = dump(source)
# Dump only structure. Rows in function bodies are code, not pg_dump table-data sections.
assert b"-- Data for Name:" not in data and b"Type: SEQUENCE SET" not in data
assert not re.search(rb"^COPY .* FROM stdin;\s*$", data, re.M)
assert not re.search(rb"^(?:CREATE (?:SUBSCRIPTION|SERVER|USER MAPPING)|ALTER ROLE .* PASSWORD)\b", data, re.M|re.I)
if re.search(rb"(?:eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{8,}\.|(?:sk_live_|shpat_|sb_secret_)[A-Za-z0-9]{12,}|postgres(?:ql)?://[^\s:/]+:[^\s@]+@)", data):
    raise ValueError("Sensitive literal requires local review before publishing")
header = ("-- HOMMIO Phase 0 / LOCAL SCHEMA ONLY / 2026-12-17\n"
          "-- Source: isolated PostgreSQL reconstruction, including historical DDL and local PT409 fixes.\n"
          "-- Scope: app schemas and local dependencies. Requires the lab roles and extensions.\n"
          "-- Missing target definitions: see docs/intelligence/2026-12-17/exit-local-acceptance.md.\n"
          "-- This is a local recovery artifact. Production DDL parity is pending.\n\n").encode()
artifact = header + data
def stable_dump(payload):
    return re.sub(rb"(?m)^\\(unrestrict|restrict) [A-Za-z0-9]+$", rb"\1", payload)

already_saved = output.exists()
if already_saved:
    previous = output.read_bytes()
    if stable_dump(previous) != stable_dump(artifact):
        raise FileExistsError(f"Existing export differs: {output}")
    artifact = previous
restore = fresh("template0")
report["restoredDatabase"] = restore
with tempfile.NamedTemporaryFile(dir=folder, prefix=".hommio-local-schema-", suffix=".sql") as pending:
    pending.write(artifact)
    pending.flush()
    subprocess.run([str(lab.bin_dir/"psql"), "-Xq", "-v", "ON_ERROR_STOP=1", *lab.conn, "-d", restore,
                    "--single-transaction", "-f", pending.name], env=lab.env, stdout=subprocess.DEVNULL,
                   check=True, timeout=180)
    assert facts(restore,inventory) == relations
    assert lab.query(restore, "select to_regclass('public." + baseline + "') is null") == "t"
    tables = [name for name,desc in relations.items() if desc.split("/")[0] in ("p","r")]
    assert all(re.fullmatch(r"\w+\.\w+", name) for name in tables)
    qualified = ['.'.join(f'"{part}"' for part in name.split('.')) for name in tables]
    terms = [f'select count(*) as n from {name}' for name in qualified]
    empty = lab.query(restore, "select sum(n) from ("+" union all ".join(terms)+") t")
    assert empty == "0"
    report["restored"] = verify(restore)
    assert report["installed"] == report["restored"]
    rows = [json.loads(line) for line in lab.query(restore, (here / "exit-legacy-source-read.sql").read_text()).splitlines()]
    expected = {"policy":(2,6), "trigger":(2,4), "parent":(2,3), "foreign_key":(3,4)}
    report["readOnlyCatalogCheck"] = {}
    for kind, (present, total) in expected.items():
        selected = [r for r in rows if r["kind"] == kind]
        missing = [r["table"] + "." + r["object"] for r in selected if r["definition"] is None]
        assert len(selected) == total and total - len(missing) == present
        report["readOnlyCatalogCheck"][kind] = {"found":present, "expected":total, "missing":missing}
    assert {r["table"]:r["table_rls"] for r in rows if r["table"] in ("legal_document","magnet_pricing_plan")} == {
        "legal_document":True, "magnet_pricing_plan":False}

    report["checks"] = {"matchingRelations":len(relations), "emptyTablesChecked":len(tables),
                        "restoredRowCount":int(empty), "fixtureTableExcluded":baseline,
                        "sha256":hashlib.sha256(artifact).hexdigest(), "bytes":len(artifact)}
    # Link only after successful verification, and never replace a user's existing export.
    if not already_saved:
        os.link(pending.name, output)
(here/"exit-local-export-result.json").write_text(json.dumps(report, indent=2)+"\n")
print(json.dumps(report["checks"]))
