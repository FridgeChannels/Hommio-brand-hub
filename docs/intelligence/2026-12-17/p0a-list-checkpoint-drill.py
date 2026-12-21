"""Run only with the isolated QA card and local database wrapper."""
import json
import subprocess
import uuid
from pathlib import Path

here = Path(__file__).resolve().parent
batch = uuid.uuid4()
db = '/private/tmp/hommio-p0a-db'


def query(sql):
    return subprocess.check_output([db, '-c', sql], text=True).strip()


def checkpoint(step):
    query_sql = f"select hi.list_checkpoint(9017,'DEMO-P0A-QA','{batch}','{step}')"
    timeout = '200ms' if step == 'reserve' else '3s'
    return json.loads(query(f"begin;set local statement_timeout='{timeout}';{query_sql};commit;"))


assert checkpoint('prepare')['state'] == 'prepared'
reserved = checkpoint('reserve')
assert reserved['state'] == 'reserved'
subprocess.run(['node', str(here / 'p0a-list-batch-browser.cjs'), '--checkpoint'], check=True)
changes = json.loads((here / 'p0a-list-checkpoint-browser-result.json').read_text())
assert all(i['card_sequence'] > reserved['through'] for i in changes['steps'])
filled = checkpoint('fill')
assert filled['state'] == 'complete' and checkpoint('fill') == filled
receipt = uuid.UUID(filled['checkpoint'])
verified = json.loads(query(f"""
select jsonb_build_object('items',count(*),'distinct_items',count(distinct item_id),
 'first',min(card_sequence),'last',max(card_sequence),'open_at_cut',count(*) filter(where after_open),
 'invented_actions',count(operation_id),'with_use',count(u.id)) from hi.list_delta d
 left join hi.receipt_use u on (u.customer_id,u.channel,u.scope_id,u.id)=(d.customer_id,d.channel,d.scope_id,d.receipt_use_id)
 where d.customer_id=9017 and d.checkpoint_id='{receipt}'"""))
assert filled['items'] == verified['items'] == verified['distinct_items'] == verified['with_use']
assert verified['invented_actions'] == 0
if verified['items']:
    assert (verified['first'], verified['last']) == (filled['cut'] + 1, filled['through'])
result = dict(job=str(batch), checkpoint=filled, baseline_readback=verified,
              observed_after_cut=[s['card_sequence'] for s in changes['steps']],
              reserve_statement_budget_ms=200, browser_checked_at=changes['checkedAt'])
(here / 'p0a-list-checkpoint-result.json').write_text(json.dumps(result, indent=2) + '\n')
print(json.dumps(result))
