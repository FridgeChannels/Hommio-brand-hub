"""Independently reconstruct only the observed local drill, from its sealed manifest onward."""
import json
from pathlib import Path
from subprocess import check_output
from uuid import UUID

root = Path(__file__).parent
proof = json.loads((root / 'p0a-list-five-catalog-result.json').read_text())
batch = UUID(proof['checkpointJob'])
last = int(proof['steps'][-1]['card_sequence'])
sql = f"""
with checkpoint as (
 select (watermark->>'cut')::bigint cut,(watermark->>'through')::bigint through,receipt_id,scope_id,
 (watermark->>'card')::uuid card,(watermark->>'permission')::uuid permit
 from hi.job where id='{batch}' and customer_id=9017 and channel='dtc' and job_type='list_checkpoint'
 and status='done' and watermark->>'state'='complete' and watermark->>'sn'='DEMO-P0A-QA'
), evidence as (
 select d.* from checkpoint j join hi.list_delta d on (d.scope_id,d.card_subject,d.permission_id)=(j.scope_id,j.card,j.permit)
 join hi.receipt_use u on (u.customer_id,u.channel,u.scope_id,u.id,u.receipt_id,u.purpose)=(d.customer_id,d.channel,d.scope_id,d.receipt_use_id,d.receipt_id,'analysis')
 where d.customer_id=9017 and d.channel='dtc' and d.sn='DEMO-P0A-QA' and
 (d.checkpoint_id=j.receipt_id or (d.operation_id is not null and d.card_sequence between j.through+1 and {last}))
), times as (select generate_series(through,{last}) seq from checkpoint)
select jsonb_agg(jsonb_build_object('sequence',seq,'activeColdBrew',counted,'observedChanges',observed) order by seq)
from (select t.seq,
 (select count(*) from (select distinct on(item_id) after_open,after_digest from evidence
  where card_sequence<=t.seq order by item_id,card_sequence desc) s
  where after_open and after_digest=extensions.digest('Cold Brew','sha256')) counted,
 (select count(*) from evidence where card_sequence<=t.seq and operation_id is not null) observed from times t) counted
"""
rows = json.loads(check_output(['/private/tmp/hommio-p0a-db','-c',sql],text=True))
assert [r['activeColdBrew'] for r in rows] == [0]+[s['openRows'] for s in proof['steps']]
assert [r['observedChanges'] for r in rows] == list(range(6))
result = dict(checkpointJob=str(batch), observed=rows, scope='registered QA card, exact label Cold Brew',source='hi.list_delta + hi.receipt_use')
(root/'p0a-list-five-replay-result.json').write_text(json.dumps(result,indent=2)+'\n')
print(rows)
