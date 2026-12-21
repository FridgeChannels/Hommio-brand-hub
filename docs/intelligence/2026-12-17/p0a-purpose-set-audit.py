"""Reconcile the real scoped browser operations and both purpose chains on the local database."""
import json
from pathlib import Path
import re
import subprocess
import sys
from datetime import datetime, timezone

here = Path(__file__).resolve().parent
prefix = 'p0a-list-renewal' if '--count' in sys.argv else 'p0a-purpose-set'
browser = json.loads((here/(prefix+'-browser.json')).read_text())
card = browser['sn']
assert re.fullmatch('DEMO-P0A-PURPOSE-[0-9A-Z]{1,16}',card)
query = """
with subject as (select id,scope_id from hi.subject where (customer_id,channel,kind,sn)=(9017,'dtc','card',:'card_sn')),
p as (select p.* from subject s join hi.permission p on (p.customer_id,p.channel,p.scope_id,p.subject_id)=(9017,'dtc',s.scope_id,s.id)),
sources as (
 select r.id receipt_id,r.origin_action_ref action_id,r.source_kind,r.purpose,r.actor_epoch,u.purpose use_name,p.revision,p.policy_version,
 case when p.policy_version='source-set-v1' then p.source_bases->>(case when r.source_kind like 'recipe_read_%' then 'local-recipe-' else 'local-list-' end||p.purpose||'-v1') else p.basis_ref::text end basis,
 r.primary_subject::text subject
 from subject s join hi.receipt r on (r.customer_id,r.channel,r.scope_id,r.primary_subject)=(9017,'dtc',s.scope_id,s.id)
 join hi.receipt_use u on (u.customer_id,u.channel,u.scope_id,u.receipt_id,u.source_subject_id)=(9017,'dtc',s.scope_id,r.id,s.id)
 join p on p.id=u.permission_id and p.purpose=u.purpose and p.revision=u.permission_revision
 where r.source_kind in ('list_batch','list_change','recipe_read_started','recipe_read_5s')
)
select jsonb_build_object('receipts',coalesce((select jsonb_agg(to_jsonb(s) order by action_id,use_name) from sources s),'[]'),
 'grants',(select jsonb_agg(jsonb_build_object('purpose',purpose,'revision',revision,'state',state,'sources',source_bases) order by purpose,revision) from p),
 'currentListRows',(select count(*) from public.hommio_list_item where (customer_id,sn)=(9017,:'card_sn')));
"""
result = subprocess.run(['/private/tmp/hommio-p0a-db','-v','card_sn='+card],input=query,text=True,capture_output=True,check=True)
audit = json.loads(result.stdout)
rows = audit['receipts']
assert all(r['basis'] for r in rows) and len({r['subject'] for r in rows})==1
def receipt_uses(event_id):
    return sorted((r['use_name'],r['revision']) for r in rows if r['action_id']==event_id)
def check_list(op, rev, count):
    seen = [r for r in rows if r['action_id']==op['operation']]
    assert sum(r['receipt_id']==op['receipt'] and r['use_name']=='service' for r in seen)==1
    assert sum(r['source_kind']=='list_change' and r['use_name']=='analysis' and r['revision']==rev for r in seen)==count
    assert sum(r['source_kind']=='list_change' for r in seen)==count
a,b,c,d,e = browser['steps']
check_list(a['add'],1,2)
check_list(b['checked'],2,1)
check_list(c['unchecked'],3,1)
check_list(d['withdrawnChange'],4,0)
for event in b['qualified'].values(): assert receipt_uses(event)==[('analysis',2),('service',2)]
for event in (c['serviceOnly']['eventId'],d['withdrawnRecipe']['eventId']): assert receipt_uses(event)==[('service',2)]
for event in e['fresh'].values(): assert receipt_uses(event)==[('analysis',5),('service',2)]
assert audit['currentListRows']==2
(here/(prefix+'-audit.json')).write_text(json.dumps({'at':datetime.now(timezone.utc).isoformat(),'card':card,**audit},indent=2)+'\n')
print(len(rows),'receipt uses verified for one store/card; confirmed service-only and resumed writes.')
