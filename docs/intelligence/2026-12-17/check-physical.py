"""Offline checks for the Phase 0 SQL drafts. No database connections or migrations."""
from collections import defaultdict
from pathlib import Path
import hashlib
import json
import os
import runpy
import re
import shutil
import subprocess
import sys
import tempfile

HERE = Path(__file__).resolve().parent
PUBLIC = HERE / "candidate-public-keys.sql"
PRIVATE = HERE / "candidate-foundation.sql"
CATALOG = HERE / "physical-catalog.json"
BASELINE = HERE.parent / "2026-12-16"
NAME = r"[a-z_][a-z_0-9]*"
REL = rf"(?:hi|public)\.{NAME}"
FK = rf"foreign key\s*\(([^)]+)\)\s*references\s+({REL})\s*\(([^)]+)\)"


def columns(raw):
    return tuple(word.strip() for word in raw.split(","))


def require(value, message):
    if not value:
        raise ValueError(message)


def split_statements(path):
    # These drafts contain no functions, multiline literals or semicolons in strings.
    sql = re.sub(r"--[^\n]*", "", path.read_text())
    return [s.strip() for s in sql.split(";") if s.strip()]


def parse_offline(statements):
    executable = os.environ.get("ECPG") or shutil.which("ecpg") or "/opt/homebrew/opt/libpq/bin/ecpg"
    version = subprocess.check_output([executable, "--version"], text=True).strip()
    with tempfile.TemporaryDirectory() as folder:
        source = Path(folder) / "review.pgc"
        source.write_text("void review(void) {\n" + "\n".join("EXEC SQL " + s + ";" for s in statements) + "\n}\n")
        subprocess.run([executable, "-o", str(source.with_suffix(".c")), str(source)], check=True)
    return version


def check(with_profile=False, with_delivery=False):
    with_profile = with_profile or with_delivery
    public_sql, private_sql = split_statements(PUBLIC), split_statements(PRIVATE)
    if with_profile:
        private_sql += split_statements(HERE / "candidate-profile-membership.sql")
    if with_delivery:
        private_sql += split_statements(HERE / "candidate-delivery.sql")
    parser = parse_offline(public_sql + private_sql)
    if with_delivery:
        post = split_statements(HERE / "candidate-product-scope-post.sql")
        renderer = runpy.run_path(str(HERE / "render-fact-partitions.py"))["render"]
        for month, bounds in [("2026-12", ("2026-12-01","2027-01-01","2027-02-01")),
                              ("2028-02", ("2028-02-01","2028-03-01","2028-04-01"))]:
            statements = [s.strip() for s in renderer(month).split(";") if s.strip()]
            require(len(statements)==10, "partition transaction/ACL")
            for i in range(2):
                name = "hi.fact_"+bounds[i][:7].replace("-","")
                require(f"create table {name} partition of hi.fact for values from ('{bounds[i]} 00:00:00+00') to ('{bounds[i+1]} 00:00:00+00')" in statements, name)
                for clause in ("enable row level security", "force row level security"):
                    require(f"alter table {name} {clause}" in statements, name)
                require(f"revoke all on {name} from public, anon, authenticated, service_role" in statements, name)
            parse_offline(post+statements)
        require(any("source_scope_kind text not null default 'store'" in s and "check(source_scope_kind='store')" in s for s in post), "public product kind")
        require(any("foreign key(customer_id,channel,source_scope_id,source_scope_kind)" in s and
                    "references hi.scope(customer_id,channel,scope_id,scope_kind) not valid" in s for s in post), "product store FK")
        print("Post-install product scope and two UTC month pairs parsed offline")
    snapshot = json.loads(CATALOG.read_text())["rows"][0]
    types, keys = defaultdict(dict), defaultdict(set)
    publication_catalog = json.loads((HERE / "banner-publication-catalog.json").read_text())["rows"][0]
    for row in snapshot["public_unique_keys"] + publication_catalog["public_unique_keys"]:
        keys["public." + row["table"]].add(columns(",".join(row["columns"])))
    public_before = {name: set(values) for name, values in keys.items()}
    for raw in (BASELINE / "catalog.jsonl").read_text().splitlines():
        row = json.loads(raw)
        if "public." + row["n"] in keys:
            for field in row["cols"]:
                col, dtype, *_ = field.split()
                types["public." + row["n"]][col] = dtype
    public_types = {"int8":"bigint", "int4":"integer"}
    for name in ("id", "customer_id", "channel"):
        actual = publication_catalog["public_fields"][name]
        require(types["public.hommio_campaign"][name] == public_types.get(actual, actual),
                "campaign key type differs from the current catalog: " + name)
    for s in public_sql:
        col = re.fullmatch(rf"alter table ({REL}) add column ({NAME}) ({NAME})", s)
        if col:
            name, key, dtype = col.groups()
            require(key not in types[name], f"public prerequisite already exists: {key}")
            types[name][key] = dtype
        else:
            idx = re.fullmatch(rf"create unique index concurrently {NAME}\s+on ({REL})\(([^)]+)\)", s)
            require(idx, "unexpected public DDL")
            keys[idx[1]].add(columns(idx[2]))
    tables, seen_edges, added = set(), [], set()
    ddl = "\n".join(private_sql)
    require(not re.search(r"^\s*(grant|create policy|insert|update|delete|drop|alter table public\.)\b", ddl, re.M),
            "unexpected access change, business write or destructive DDL")
    for s in private_sql:
        create = re.match(rf"create table ({REL})\s*\(", s)
        alter = re.match(rf"alter table ({REL})\s+add\b", s)
        if not (create or alter):
            continue
        table = (create or alter)[1]
        if create:
            require(table not in tables, table)
            tables.add(table)
            raw_cols = re.findall(rf"^  ({NAME})\s+(bigint|smallint|integer|uuid|text|bytea|boolean|timestamptz|jsonb|numeric|interval)\b", s, re.M)
            require(len(raw_cols) == len(dict(raw_cols)), f"duplicate column in {table}")
            types[table].update(raw_cols)
        for col, dtype in re.findall(rf"add column ({NAME}) ({NAME})", s):
            types[table][col] = dtype
        for group in re.finditer(r"(primary key|unique(?: nulls not distinct)?)\s*\(([^)]+)\)", s):
            key = columns(group[2])
            require(all(col in types[table] for col in key), (table, key))
            keys[table].add(key)
        matches = [(columns(child), parent, columns(target)) for child, parent, target in re.findall(FK, s)]
        for col, parent, target in re.findall(rf"^  ({NAME}) [^\n,]+? references ({REL})\(([^)]+)\)", s, re.M):
            matches.append(((col,), parent, columns(target)))
        require(len(matches) == len(re.findall(r"\breferences\b", s)), f"unparsed FK in {table}")
        for local, parent, target in matches:
            require(target in keys[parent], f"missing unique target in install order: {parent}{target}")
            require(len(local) == len(target), (table, parent))
            for a, b in zip(local, target):
                require(types[table][a] == types[parent][b], (table, a, parent, b))
            if parent.startswith("hi."):
                require(local[:2] == target[:2] == ("customer_id","channel"), f"missing tenant key: {table}")
            elif target not in public_before[parent]:
                added.add((parent, target))
            seen_edges.append((table, local, parent, target))
    for table in tables:
        for clause in ["enable row level security","force row level security"]:
            require(f"alter table {table} {clause}" in private_sql, (table, clause))
        require(f"revoke all on {table} from public, anon, authenticated, service_role" in private_sql, table)
    allowed_channels = "check(channel in ('dtc','amazon'))"
    scope_ddl = next(s for s in private_sql if s.startswith("create table hi.scope ("))
    require(allowed_channels in scope_ddl and ddl.count(allowed_channels) == 1,
            "channel allowlist must be defined only at the source scope")
    scoped = {"hi.scope"}
    while True:
        expanded = scoped | {child for child, _, parent, _ in seen_edges if parent in scoped}
        if expanded == scoped:
            break
        scoped = expanded
    require(scoped == tables, f"tables without a foreign key path to scope: {tables - scoped}")
    require(re.search(r"\) partition by range\(received_at\)", ddl), "missing fact partition key")
    require("unique(customer_id,channel,scope_id,environment,source_kind,source_key,source_revision)" in ddl, "missing source namespace")
    require(any(t=="hi.receipt" and p=="hi.receipt_use" for t,_,p,_ in seen_edges), "missing initial receipt use")
    require(all(p not in {"hi.content_publication","hi.strategy"} for t,_,p,_ in seen_edges if t=="hi.external_campaign_version"),
            "campaign requires onsite publication")
    edge_set = set(seen_edges)
    scope = ("customer_id", "channel", "scope_id")
    def hard_link(child, left, parent, right):
        expected = ("hi."+child, scope+columns(left), "hi."+parent, scope+columns(right))
        require(expected in edge_set, f"missing required business relation: {child} -> {parent}")
    hard_link("list_delta","receipt_use_id,receipt_id,card_subject,purpose,permission_id",
              "receipt_use","id,receipt_id,source_subject_id,purpose,permission_id")
    hard_link("receipt_use","permission_id,source_subject_id,purpose,permission_revision",
              "permission","id,subject_id,purpose,revision")
    hard_link("receipt_attribution","binding_id,person_id","binding","id,person_id")
    hard_link("interpretation_input","material_use_id,material_receipt_id,purpose",
              "receipt_use","id,receipt_id,purpose")
    hard_link("fact","used_interpretation_id,response_to","interpretation","id,receipt_id")
    hard_link("external_message_version","campaign_version_id,platform,account_ref,campaign_ref",
              "external_campaign_version","id,platform,account_ref,campaign_ref")
    if with_profile:
        hard_link("survey_proof","map_id,survey_id,question_id,question_rev,option_key,definition_id,subject_kind",
                  "question_map","id,survey_id,question_id,question_rev,option_key,definition_id,subject_kind")
        hard_link("survey_proof","receipt_use_id,receipt_id,subject_id,purpose,permission_id",
                  "receipt_use","id,receipt_id,source_subject_id,purpose,permission_id")
        hard_link("external_proof","identity_id,platform,account_ref,subject_id","external_identity","id,provider,account_ref,person_id")
        hard_link("profile_selection","evidence_id,subject_id,definition_id,purpose,subject_wide","evidence","id,subject_id,definition_id,purpose,subject_wide")
        hard_link("membership","batch_id,platform,account_ref,group_kind,axis,target_id,absence_proven,coverage",
                  "membership_batch","batch_id,platform,account_ref,group_kind,axis,target_id,absence_proven,coverage")
        hard_link("campaign_group_ref","group_id,platform,account_ref,group_kind,remote_id",
                  "group_ref","id,platform,account_ref,group_kind,remote_id")
        hard_link("member_change","current_id,subject_id,group_id,purpose,current_result,current_version_id",
                  "membership","id,subject_id,group_id,purpose,result,group_version_id")
    if with_delivery:
        hard_link("delivery","source_use_id,receipt_id,source_subject_id,purpose",
                  "receipt_use","id,receipt_id,source_subject_id,purpose")
        hard_link("delivery","person_permission_id,person_id,purpose,person_permission_revision",
                  "permission","id,subject_id,purpose,revision")
        hard_link("delivery","identity_id,platform,account_ref,person_id",
                  "external_identity","id,provider,account_ref,person_id")
        hard_link("delivery","mapping_id,platform,account_ref,operation,purpose",
                  "destination_mapping","id,platform,account_ref,operation,purpose")
        hard_link("delivery_attempt","connection_id,platform,account_ref",
                  "connection","id,platform,account_ref")
        hard_link("delivery_attempt","delivery_id,platform,account_ref",
                  "delivery","id,platform,account_ref")
        for suffix in ("platform,account_ref,receipt_id,operation","platform,account_ref,external_key"):
            require(scope+columns(suffix) in keys["hi.delivery"], "unstable delivery key: "+suffix)
        require((scope+columns("delivery_id,attempt_no")) in keys["hi.delivery_attempt"], "ambiguous attempt")
    require("check(decision_id is null or num_nonnulls" not in ddl, "legacy product requirement returned")
    interpretation = next(s for s in private_sql if s.startswith("create table hi.interpretation ("))
    require("check(valid_until>effective_at)" in interpretation and "valid_until>available_at" not in interpretation,
            "late interpretation cannot retain its original intent window")
    publication = "hi.content_publication"
    require("alter table hi.external_campaign_version add column source_archived boolean" in private_sql,
            "missing nullable, independent archive observation")
    for child_cols, parent, parent_cols in [
        ("customer_id,channel,source_scope_id,market_route_id,scope_id", "hi.market_route", "customer_id,channel,scope_id,id,market_scope_id"),
        ("local_campaign_id,customer_id,channel", "public.hommio_campaign", "id,customer_id,channel"),
        ("customer_id,channel,scope_id,object_id,object_revision", "hi.object_revision", "customer_id,channel,scope_id,object_id,revision"),
    ]:
        require((publication, columns(child_cols), parent, columns(parent_cols)) in edge_set, (parent, child_cols))
    for field, parent in [("campaign_version_id","external_campaign_version"),
                          ("source_audience_version_id","external_campaign_audience_version"),
                          ("message_version_id","external_message_version")]:
        require((publication, columns(f"customer_id,channel,source_scope_id,{field},platform,account_ref,campaign_ref"),
                 "hi."+parent, scope+columns("id,platform,account_ref,campaign_ref")) in edge_set, parent)
    require(added == {("public.hommio_campaign", columns("id,customer_id,channel")),
                      ("public.hommio_product", columns("id,customer_id,channel,source_scope_id")),
                      ("public.hommio_event", columns("id,customer_id,channel"))},
            "unexpected prerequisite drift against the captured catalogs")
    hashes = (BASELINE/"phase0/SHA256SUMS").read_text().splitlines()
    for line in hashes:
        digest, name = line.split(maxsplit=1)
        require(hashlib.sha256((BASELINE/"phase0"/name).read_bytes()).hexdigest() == digest, name)
    print(f"{parser}; prerequisite statements {len(public_sql)}; private statements {len(private_sql)}")
    print(f"{len(tables)} private tables; {len(seen_edges)} FK declarations; {len(added)} prerequisite public unique keys; {len(hashes)} archived hashes matched")
    for name, key in sorted(added):
        print(name + str(key))
    print("private SQL sha256", hashlib.sha256(PRIVATE.read_bytes()).hexdigest())
    if with_profile:
        print("profile/membership SQL sha256", hashlib.sha256((HERE / "candidate-profile-membership.sql").read_bytes()).hexdigest())


if __name__ == "__main__":
    if sys.argv[1:] not in ([], ["--with-profile"], ["--with-delivery"]):
        sys.exit("usage: check-physical.py [--with-profile | --with-delivery]")
    check(bool(sys.argv[1:]), sys.argv[1:] == ["--with-delivery"])
