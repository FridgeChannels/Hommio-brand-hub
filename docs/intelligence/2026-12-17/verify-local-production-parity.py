"""Check the captured catalog and original order behavior before, after, and on restore."""
import json
import runpy
from pathlib import Path
here = Path(__file__).resolve().parent
lab = runpy.run_path(str(here / "local-list-setup.py"))
base = json.loads((here / "production-catalog-20261218.json").read_text())
variants = json.loads((here / "exit-local-upgrade-parity-result.json").read_text())["variants"]
sql = (here / "exit-legacy-source-read.sql").read_text().replace("SET LOCAL search_path = pg_catalog;", "SET LOCAL search_path = public;")
def normalize(rows):
    result={}
    for row in rows:
        if row["kind"]=="trigger":
            row["definition"]["function_acl"].sort()
        result[row["object"]]=row
    return result
want=normalize(base["definitions"])
report={}
for stage,data in variants.items():
    db=data["db"]
    lab["require_local"](db)
    actual=normalize(map(json.loads,lab["query"](db,sql).splitlines()))
    assert actual==want, [x for x in want if actual.get(x)!=want[x]]
    checks=dict(x.split("|",1) for x in lab["query"](db,(here/"local-production-order-check.sql").read_text()).splitlines())
    assert checks=={"order timestamp updated":"t","payment references original order":"1","account A reads its order":"PARITY-OWNER-A",
                    "account B reads its order":"PARITY-OWNER-B"}, checks
    report[stage]={"matching_definitions":len(actual),"order_checks":checks}
(here/"local-production-order-results.json").write_text(json.dumps(report,indent=2)+"\n")
print(report)
