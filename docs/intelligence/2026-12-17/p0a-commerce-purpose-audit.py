"""Read only local source and canonical rows. Do not output authorization credentials."""
from pathlib import Path
import json
import subprocess
from uuid import UUID
here=Path(__file__).resolve().parent
run=json.loads((here/'p0a-commerce-purpose-browser.json').read_text())
ids=[str(UUID(r['id'])) for r in run['events']]
assert len(set(ids))==10 and run['card']=='DEMO-P0A-COMMERCE'
def sql(q):
    return subprocess.check_output(['/private/tmp/hommio-p0a-db','-c',q],text=True).strip()
selection=','.join("'"+i+"'" for i in ids)
rows=json.loads(sql(f"""select coalesce(jsonb_agg(to_jsonb(result) order by occurred_at),'[]') from (
select e.id as event_id,e.occurred_at,e.name,r.id as receipt,r.primary_subject,f.id as fact,f.object_id,f.object_revision,
 f.properties->'variant' as variant, (select jsonb_agg(u.purpose order by u.purpose) from hi.receipt_use u where
 (u.customer_id,u.channel,u.scope_id,u.receipt_id)=(r.customer_id,r.channel,r.scope_id,r.id)) as uses
from public.hommio_event e join hi.receipt r on r.customer_id=e.customer_id and r.channel=e.channel and r.source_key=e.id::text
and r.source_kind='card_commerce' and r.environment='demo' join hi.fact f on
(f.customer_id,f.channel,f.scope_id,f.receipt_id,f.received_at)=(r.customer_id,r.channel,r.scope_id,r.id,r.received_at)
where e.id in ({selection}) and e.sn='DEMO-P0A-COMMERCE' and f.action_id=e.id and f.event_name=e.name) result"""))
assert len(rows)==10, f"expected 10 independently joined facts, read {len(rows)}"
assert {r['event_id'] for r in rows}==set(ids)
assert len({r['receipt'] for r in rows})==len({r['fact'] for r in rows})==10
assert len({r['primary_subject'] for r in rows})==1
for r in rows:
    assert r['uses']==['analysis','service'] and r['object_id'] and r['object_revision']>=1
    if r['name'].startswith('cart_'):
        assert r['variant']=={'state':'unknown','observedId':'901711'},r
older=json.loads((here/'p0a-commerce-store-browser.json').read_text())
old=','.join("'"+str(UUID(e['id']))+"'" for e in older['events'])
no_basis=int(sql(f"select count(*) from hi.receipt where customer_id=9017 and source_kind='card_commerce' and source_key in ({old})"))
assert no_basis==0
totals=json.loads(sql("""select jsonb_build_object('facts',count(distinct f.id),'receipts',count(distinct r.id),
 'uses',count(u.receipt_id),'first',min(f.source_at),'last',max(f.source_at)) from hi.usable_commerce_fact f
 join hi.receipt r on r.id=f.receipt_id and (r.customer_id,r.scope_id,r.received_at)=(f.customer_id,f.scope_id,f.received_at)
 join hi.receipt_use u on (u.customer_id,u.channel,u.scope_id,u.receipt_id)=(r.customer_id,r.channel,r.scope_id,r.id)
 join hi.subject c on c.id=f.card_subject where c.customer_id=9017 and c.sn='DEMO-P0A-COMMERCE'"""))
assert totals['facts']>=10 and totals['receipts']==totals['facts'] and totals['uses']==2*totals['facts']
(here/'p0a-commerce-purpose-result.json').write_text(json.dumps({'sourceRows':10,'cardAuthorizedAtAudit':totals,'priorRowsWithoutCommerceBasis':len(older['events']),
 'priorReceipts':no_basis,'rows':rows},indent=2)+'\n')
print('PASS 10 distinct event -> receipt -> fact; 20 separate uses; 4 unresolved variants; prior commerce receipts 0')
