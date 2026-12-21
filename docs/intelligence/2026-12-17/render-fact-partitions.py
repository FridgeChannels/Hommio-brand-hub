"""Print candidate SQL for two adjacent UTC receipt months. Never connects to a database."""
import argparse
from datetime import date
import re


def next_month(day):
    return date(day.year + (day.month == 12), day.month % 12 + 1, 1)


def render(month):
    if not re.fullmatch(r"[0-9]{4}-(0[1-9]|1[0-2])", month):
        raise ValueError("expected month in YYYY-MM format")
    start = date.fromisoformat(month + "-01")
    sql = ["begin;"]
    for _ in range(2):
        end = next_month(start)
        name = f"hi.fact_{start.year:04}{start.month:02}"
        sql += [f"create table {name} partition of hi.fact for values "
                f"from ('{start} 00:00:00+00') to ('{end} 00:00:00+00');",
                f"alter table {name} enable row level security;",
                f"alter table {name} force row level security;",
                f"revoke all on {name} from public, anon, authenticated, service_role;"]
        start = end
    return "\n".join(sql + ["commit;"])


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("month", help="first receipt month (UTC), e.g. 2026-12")
    print(render(parser.parse_args().month))
