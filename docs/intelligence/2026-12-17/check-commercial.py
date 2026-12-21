"""Check the accepted constraint removals and shopping-list dependencies in the current DDL, offline."""
import csv
import importlib.util
import re
from collections import Counter, defaultdict
from pathlib import Path

HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("physical_review", HERE / "check-physical.py")
review = importlib.util.module_from_spec(spec)
spec.loader.exec_module(review)
BASE = HERE / "candidate-foundation.sql"
EXT = HERE / "candidate-profile-membership.sql"
ROOTS = set("list_delta fact utterance_source control actor_grant audit tombstone job".split())
REPORT_ROOTS = ROOTS | set("evidence feature lineage list_proof".split())


def inventory():
    dependencies = defaultdict(set)
    counts = defaultdict(Counter)
    for file in (BASE, EXT):
        for stmt in review.split_statements(file):
            table = re.match(r"(?:create table|alter table) hi\.(\w+)", stmt)
            index = re.match(r"create (?:unique )?index \w+\s+on hi\.(\w+)", stmt)
            if index:
                counts[index[1]]["index"] += 1
            if table:
                n = table[1]
                dependencies[n].update(re.findall(r"\breferences hi\.(\w+)", stmt))
                counts[n]["pk"] += len(re.findall(r"\bprimary key\s*\(", stmt))
                counts[n]["unique"] += len(re.findall(r"\bunique(?: nulls not distinct)?\s*\(", stmt))
                counts[n]["fk"] += len(re.findall(r"\breferences\b", stmt))
    return dependencies, counts


def closure(roots, dependencies):
    names = set(roots)
    while True:
        expanded = names.union(*(dependencies[n] for n in names))
        if expanded == names:
            return names
        names = expanded


def check_approved_constraints():
    k = "customer_id,channel,scope_id"
    # Confirm each superseded constraint is absent and its stronger replacement still exists.
    pairs = [
        ("receipt_use", f"unique({k},receipt_id,source_subject_id,purpose,permission_id,permission_revision)",
         f"unique({k},receipt_id,source_subject_id,purpose,permission_id)"),
        ("opportunity", f"unique({k},decision_id,placement,object_id,position)",
         f"unique({k},decision_id,placement,position)"),
        ("receipt", f"foreign key({k}) references hi.scope({k})",
         f"foreign key({k},home_kind) references hi.scope({k},scope_kind)"),
        ("receipt", f"foreign key({k},permission_id,primary_subject) references hi.permission({k},id,subject_id)",
         f"foreign key({k},permission_id,primary_subject,purpose) references hi.permission({k},id,subject_id,purpose)"),
        ("list_delta", f"foreign key({k},undo_of) references hi.list_delta({k},id)",
         f"foreign key({k},undo_of,sn) references hi.list_delta({k},id,sn)"),
        ("subject", f"foreign key({k}) references hi.scope({k})",
         f"foreign key ({k},home_kind) references hi.scope({k},scope_kind)"),
        ("offer", f"foreign key({k}) references hi.scope({k})",
         f"foreign key({k},market_kind) references hi.scope({k},scope_kind)"),
        ("list_delta", f"foreign key({k},receipt_id) references hi.receipt({k},id)",
         f"foreign key({k},receipt_id,card_subject,receipt_kind) references hi.receipt({k},id,primary_subject,source_kind)"),
        ("interpretation_input", f"foreign key({k},interpretation_id) references hi.interpretation({k},id)",
         f"foreign key({k},interpretation_id,purpose) references hi.interpretation({k},id,purpose)"),
    ]
    for table in ("evidence", "feature"):
        pairs.append((table, f"foreign key({k},permission_id,subject_id) references hi.permission({k},id,subject_id)",
                      f"foreign key({k},permission_id,subject_id,purpose) references hi.permission({k},id,subject_id,purpose)"))
    statements = review.split_statements(BASE)
    for table, weak, strong in pairs:
        clauses = [s for s in statements if re.match(rf"(create|alter) table hi\.{table}\b", s)]
        ddl = re.sub(r"\s+", " ", " ".join(clauses))
        assert weak not in ddl, f"hi.{table}: redundant clause still present: {weak}"
        assert strong in ddl, f"hi.{table}: required replacement missing: {strong}"
    print(f"{len(pairs)} approved removals and their retained constraints verified")


if __name__ == "__main__":
    deps, counts = inventory()
    first = closure(ROOTS, deps)
    expanded = closure(REPORT_ROOTS, deps)
    check_approved_constraints()
    total = sum(counts.values(), Counter())
    assert len(deps) == 55 and {"variant", "content_publication"} <= deps.keys() and total == Counter(pk=55, unique=109, fk=190, index=64)
    assert (len(first), len(expanded)) == (23, 29)
    print("Current candidate", len(deps), "tables", dict(total))
    print("H04 scoped capture and archive:", len(first), ", ".join(sorted(first)))
    print("H04 plus reusable evidence and features:", len(expanded), "adds", ", ".join(sorted(expanded - first)))
    with (HERE / "commercial-scope.csv").open(encoding="utf-8-sig", newline="") as file:
        rows = list(csv.DictReader(file))
    with (HERE / "physical-impact.csv").open(encoding="utf-8-sig", newline="") as file:
        expected = {r["对象"] for r in csv.DictReader(file) if r["证据分类"] != "实库审计对象"}
    assert len(rows) == len(expected) and {r["对象"] for r in rows} == expected
    assert {r["对象"] for r in rows if r["清单采集试点依赖"] == "是"} == {"hi." + n for n in first}
    assert {r["对象"] for r in rows if r["两批已声明基表"] == "是"} == {"hi." + n for n in deps}
    assert all(all(r.values()) for r in rows)
    print("Classified", len(rows), "selected, deferred, derived and R1 objects")
    review.check(with_profile=True)
