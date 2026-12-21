"""Exercise the candidate SELECTs and relevant CHECK expressions on scalar inputs only."""
from pathlib import Path
import re
import sqlite3

HERE = Path(__file__).resolve().parent
sql = (HERE / "profile-member-read.sql").read_text()
profile_sql, member_sql = [s.strip() for s in re.sub(r"--[^\n]*", "", sql).split(";") if s.strip()]
ddl = (HERE / "candidate-profile-membership.sql").read_text()
db = sqlite3.connect(":memory:")
db.execute("pragma query_only = on")
scope = dict(customer_id=1, channel="dtc", scope_id=1, subject_id=1, purpose="serve")
request = dict(scope, group_id=1, definition_id=1, actor_ok=1, access_ok=1, as_of=20, known_at=20)
prop = dict(scope, definition_id=1, revision=1, effective_at=10, available_at=10,
            valid_until=30, source_ok=1, state="selected", value_ref=11)
member = dict(scope, group_id=1, effective_at=10, observed_at=10, available_at=10,
              expires_at=30, source_order=1, source_ok=1, history_ok=1, result="yes")
cases = []


def relation(name, shape, rows):
    columns = ",".join(shape)
    if not rows:
        return f"{name}({columns}) as (select {','.join('NULL' for _ in shape)} where false)", []
    tuples = ",".join("(" + ",".join("?" for _ in shape) + ")" for _ in rows)
    return f"{name}({columns}) as (values {tuples})", [row[c] for row in rows for c in shape]


def read_case(name, sql, rows, expected, **changes):
    q, args = relation("request_scope", request, [dict(request, **changes)])
    profile = sql == profile_sql
    r, values = relation("property_rows" if profile else "member_rows", prop if profile else member, rows)
    assert sql.startswith("with eligible")
    actual = db.execute("with " + q + "," + r + "," + sql[5:], args + values).fetchall()
    assert actual == expected, (name, actual, expected)
    cases.append(name)


read_case("empty profile", profile_sql, [], [(1, "unknown", None)])
read_case("same subject", profile_sql, [prop], [(1, "selected", 11)])
for key, other in dict(customer_id=2, channel="amazon", scope_id=2, subject_id=2,
                       purpose="train", definition_id=2).items():
    read_case("exclude other " + key, profile_sql, [dict(prop, **{key: other})], [(1, "unknown", None)])
for state in ["withdrawn", "conflict", "cleared"]:
    read_case(state + " cannot revive prior value", profile_sql,
              [prop, dict(prop, revision=2, state=state)], [(1, state, None)])
read_case("replacement expires", profile_sql, [prop, dict(prop, revision=2, valid_until=20)], [(1, "expired", None)])
read_case("source no longer usable", profile_sql, [prop, dict(prop, revision=2, source_ok=None)], [(1, "unavailable", None)])
read_case("late correction unavailable then", profile_sql,
          [prop, dict(prop, revision=2, available_at=21, value_ref=22)], [(1, "selected", 11)])
read_case("same past with later knowledge", profile_sql,
          [prop, dict(prop, revision=2, available_at=21, value_ref=22)], [(1, "selected", 22)], known_at=22)
read_case("revoked reader on historical date", profile_sql, [prop], [], access_ok=0, as_of=12)
read_case("no observed membership", member_sql, [], [(1, "unknown", None, None)])
read_case("latest positive", member_sql, [member], [(1, "yes", "yes", 10)])
read_case("confirmation date distinct from effective date", member_sql,
          [dict(member, observed_at=15, available_at=16)], [(1, "yes", "yes", 15)])
gap = dict(member, result="unknown", effective_at=15, available_at=16)
read_case("incomplete after yes", member_sql, [member, gap], [(1, "unknown", "yes", 10)])
read_case("explicit exit after gap", member_sql,
          [member, gap, dict(member, result="no", effective_at=17, observed_at=18, available_at=19)], [(1, "no", "no", 18)])
read_case("expiry is unknown", member_sql, [dict(member, expires_at=20)], [(1, "unknown", "yes", 10)])
read_case("history no longer permitted", member_sql, [dict(member, history_ok=0, source_ok=0)], [(1, "unknown", None, None)])
read_case("denied actor learns no membership", member_sql, [member], [], actor_ok=0)
read_case("other group ignored", member_sql, [dict(member, group_id=2)], [(1, "unknown", None, None)])

for first, second in [(member, dict(member, result="no")), (dict(member, result="no"), member)]:
    read_case("same source position contradicts in either order", member_sql, [first, second], [(1, "unknown", None, None)])
read_case("duplicate with identical meaning", member_sql, [member, member], [(1, "yes", "yes", 10)])
read_case("missing relative order", member_sql, [member, dict(member, result="no", source_order=None)], [(1, "unknown", None, None)])
read_case("documented correction ordering", member_sql, [member, dict(member, result="no", source_order=2)], [(1, "no", "no", 10)])
read_case("later correction not yet visible", member_sql, [member, dict(member, result="no", available_at=21)], [(1, "yes", "yes", 10)])
read_case("later correction now visible", member_sql, [member, dict(member, result="no", available_at=21)], [(1, "no", "no", 10)], known_at=22)


def ddl_check(name, start, values, expected):
    # CHECK clauses below have simple balanced parentheses, no parentheses inside strings.
    begin = ddl.index("check(" + start) + len("check(")
    depth, end = 1, begin
    while depth:
        depth += (ddl[end] == "(") - (ddl[end] == ")")
        end += 1
    expr = ddl[begin:end - 1]
    source, args = relation("v", values, [values])
    actual = db.execute("with " + source + " select " + expr + " from v", args).fetchone()[0]
    # A SQL CHECK accepts unknown. Require an explicit false for every rejection here.
    assert actual == expected, (name, actual, expected)
    cases.append(name)


seal = dict(absence_proven=1, coverage="complete", consistency="stable_snapshot", source_as_of=11, validation_ref="proof")
ddl_check("complete snapshot can certify scope", "not absence_proven", seal, 1)
for key, other in dict(coverage="partial", consistency="unproven", source_as_of=None, validation_ref=None).items():
    ddl_check("absence certificate rejects " + key, "not absence_proven", dict(seal, **{key: other}), 0)
ddl_check("uncertified absence", "(basis='listed'", dict(basis="absent_in_scope", absence_proven=0, result="no"), 0)
ddl_check("partial source cannot turn unresolved into no", "(basis='listed'", dict(basis="unresolved", absence_proven=0, result="no"), 0)
ddl_check("failed source cannot publish definite fact", "coverage<>'failed'", dict(coverage="failed", basis="listed"), 0)
axis = dict(axis="person", target_id=1, identity_id=2, group_id=1)
ddl_check("same UUID other axis", "(axis='person' and target_id=identity_id", axis, 0)
exit_case = dict(change_kind="exit", previous_result="yes", current_result="no", previous_version_id=1, current_version_id=1)
ddl_check("confirmed opposite values on same rule", "change_kind<>'exit'", exit_case, 1)
ddl_check("unknown is not exit", "change_kind<>'exit'", dict(exit_case, current_result="unknown"), 0)
ddl_check("changed rule is not organic exit", "change_kind<>'exit'", dict(exit_case, current_version_id=2), 0)
resolved = dict(resolution="resolved", group_id=1, remote_id="ref", group_kind="segment",
                version_mode="current", group_version_id=None)
ddl_check("source audience can follow live group", "(resolution='resolved'", resolved, 1)
ddl_check("pinned source needs exact revision", "(resolution='resolved'", dict(resolved, version_mode="pinned"), 0)
ddl_check("unresolved exclusion cannot carry actionable group", "(resolution='resolved'", dict(resolved, resolution="unknown"), 0)
impact_sql = re.sub(r"--[^\n]*", "", (HERE / "profile-impact-read.sql").read_text()).strip()
root = dict(scope, evidence_id=91)
line = dict(root, feature_id=81)
s = dict(scope, id=71, evidence_id=91, feature_id=None)
i = dict(scope, selection_id=72, evidence_id=91, feature_id=None)


def impact_case(name, lineage, selections, inputs, expected):
    ctes, bindings = [], []
    query = impact_sql
    for table, shape, data in [("lineage", line, lineage), ("profile_selection", s, selections),
                               ("profile_selection_input", i, inputs)]:
        cte, args = relation(table, shape, data)
        ctes.append(cte)
        bindings.extend(args)
        query = query.replace("hi." + table + " ", table + " ")
    actual = db.execute("with " + ",".join(ctes) + "," + query[5:], bindings + list(root.values())).fetchall()
    assert actual == expected, (name, actual, expected)
    cases.append(name)


impact_case("empty reverse lookup", [], [], [], [])
impact_case("winner reference without input copy", [], [s], [], [("selection", 71)])
impact_case("non-winning input also invalidates selection", [], [], [i], [("selection", 72)])
impact_case("derived feature winner and input", [line], [dict(s, evidence_id=None, feature_id=81)],
            [dict(i, evidence_id=None, feature_id=81)], [("feature", 81), ("selection", 71), ("selection", 72)])
impact_case("overlap produces one invalidation", [line, line], [s], [dict(i, selection_id=71)],
            [("feature", 81), ("selection", 71)])
for key, other in dict(customer_id=2, channel="amazon", scope_id=2, subject_id=2, purpose="train").items():
    impact_case("reverse lookup excludes other " + key, [dict(line, **{key: other})], [dict(s, **{key: other})],
                [dict(i, **{key: other})], [])
print(f"{len(cases)} offline SQL behavior checks passed (read-only SQLite {sqlite3.sqlite_version})")
