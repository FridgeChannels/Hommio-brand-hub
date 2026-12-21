"""Evaluate the candidate CHECK expressions and receipt response with synthetic SQLite SELECTs only."""
from pathlib import Path
import re
import sqlite3

HERE = Path(__file__).resolve().parent
DDL = (HERE / "candidate-foundation.sql").read_text()
db = sqlite3.connect(":memory:")
db.execute("pragma query_only=on")


def check_expr(table, prefix):
    body = DDL.split("create table hi." + table + " (", 1)[1].split("\n);", 1)[0]
    start = body.index("check(" + prefix) + len("check(")
    depth = 1
    for pos in range(start, len(body)):
        depth += (body[pos] == "(") - (body[pos] == ")")
        if not depth:
            return body[start:pos]
    raise ValueError(prefix)


def matches(expression, **values):
    columns = ", ".join(":" + name + " as " + name for name in values)
    return db.execute("select (" + expression + ") from (select " + columns + ")", values).fetchone()[0]


def verify_structure():
    allowed = check_expr("list_delta", "receipt_kind in")
    branch = check_expr("list_delta", "(receipt_kind")
    subject = check_expr("receipt", "source_kind not in")
    fields = dict(operation_id="op", checkpoint_id=None, action="add", batch_id=None, child_ordinal=0,
                  undo_of=None, before_object=None, before_open=None, before_digest=None,
                  after_open=1, after_digest="digest")
    for kind, changes, expected in [
        ("list_manual_submit", {}, 1), ("list_manual_submit", {"action": "edit"}, 1),
        ("list_manual_submit", {"operation_id": None}, 0), ("list_manual_submit", {"action": "remove"}, 0),
        ("list_manual_submit", {"checkpoint_id": "snapshot"}, 0), ("list_manual_submit", {"action": "baseline"}, 0),
        ("list_change", {"action": "remove"}, 1), ("list_change", {"operation_id": None}, 0),
        ("list_baseline", {"operation_id": None, "checkpoint_id": "snapshot", "action": "baseline"}, 1),
        ("list_checkpoint", {}, 0),
    ]:
        values = fields | {"receipt_kind": kind} | changes
        actual = matches(allowed, **values) and matches(branch, **values)
        assert actual == expected, (kind, changes, actual, expected)
    for kind in ("list_manual_submit", "list_change", "list_baseline", "list_checkpoint"):
        assert matches(subject, source_kind=kind, primary_subject=None) == 0
        assert matches(subject, source_kind=kind, primary_subject="card") == 1
    print("18 candidate CHECK cases passed")


def verify_response():
    sql = (HERE / "list-submission-read.sql").read_text()
    sql = re.sub(r"(?m)^--.*$", "", sql).strip()
    assert sql.startswith("select ") and ";" not in sql.rstrip(";")
    default = dict(access_ok=1, envelope_matches=1, op_committed=0, terminal=None,
                   archive_ok=1, source_state=None, source_verified=0)
    bindings = ", ".join(":" + name + " as " + name for name in default)
    sql = "with submission_observation as (select " + bindings + ") " + sql
    tests = [
        ("before confirmation", {}, ("unknown", "unconfirmed")),
        ("committed, archive missing", {"op_committed": 1}, ("applied", "unconfirmed")),
        ("verified original only", {"source_state": "ready", "source_verified": 1}, ("unknown", "ready")),
        ("both confirmed", {"op_committed": 1, "source_state": "ready", "source_verified": 1}, ("applied", "ready")),
        ("replay after response loss", {"op_committed": 1, "terminal": "applied"}, ("applied", "unconfirmed")),
        ("duplicate typed again", {"terminal": "unchanged", "source_state": "ready", "source_verified": 1}, ("unchanged", "ready")),
        ("old version", {"terminal": "conflict", "source_state": "ready", "source_verified": 1}, ("conflict", "ready")),
        ("worker delayed", {"op_committed": 1, "source_state": "pending"}, ("applied", "pending")),
        ("archive repair", {"op_committed": 1, "source_state": "failed"}, ("applied", "failed")),
        ("unverified bytes", {"source_state": "ready"}, ("unknown", "unconfirmed")),
        ("expired or revoked", {"archive_ok": 0, "source_state": "ready", "source_verified": 1}, ("unknown", "unavailable")),
        ("deleted", {"source_state": "deleted"}, ("unknown", "unavailable")),
        ("contradictory business evidence", {"op_committed": 1, "terminal": "conflict"}, ("reconcile", "unconfirmed")),
        ("same key different input", {"envelope_matches": 0, "op_committed": 1}, ("key_conflict", "unavailable")),
        ("cross-device access", {"access_ok": 0, "op_committed": 1}, None),
        ("unknown owner", {"access_ok": None}, None),
        ("unproven envelope", {"envelope_matches": None}, ("unknown", "unavailable")),
        ("archived terminal success", {"terminal": "applied"}, ("applied", "unconfirmed")),
    ]
    for title, overrides, expected in tests:
        actual = db.execute(sql, default | overrides).fetchone()
        assert actual == expected, (title, actual, expected)
    print(len(tests), "candidate receipt response cases passed")


verify_structure()
verify_response()
