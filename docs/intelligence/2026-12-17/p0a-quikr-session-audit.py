"""Join each browser turn to its one store/card receipt, two uses and session."""
import json
import subprocess
import sys
from datetime import datetime,timezone
from pathlib import Path

here=Path(__file__).resolve().parent
needs='--needs' in sys.argv
prefix='p0a-quikr-needs' if needs else 'p0a-quikr-session'
proof=json.loads((here/(prefix+'-browser.json')).read_text())
query="""
select jsonb_agg(jsonb_build_object('turn',r.origin_action_ref,'receipt',r.id,'session',sess.id,'epoch',r.actor_epoch,
 'sourceUnit',card.kind,'durationAtMost24Hours',sess.expires_at<=sess.started_at+interval '24 hours',
 'archive',a.id,'bytesMatch',a.digest=r.digest,'reply',reply.id,'uses',(
 select jsonb_agg(jsonb_build_object('use',u.purpose,'revision',p.revision,'grant',p.id) order by u.purpose)
 from hi.receipt_use u join hi.permission p on (p.customer_id,p.channel,p.scope_id,p.id,p.revision)=(u.customer_id,u.channel,u.scope_id,u.permission_id,u.permission_revision)
 where (u.customer_id,u.channel,u.scope_id,u.receipt_id,u.source_subject_id)=(r.customer_id,r.channel,r.scope_id,r.id,card.id))) order by r.occurred_at)
from hi.receipt r join hi.subject card on (card.customer_id,card.channel,card.scope_id,card.id,card.kind,card.sn)=(9017,'dtc',r.scope_id,r.primary_subject,'card',:'sn')
join hi.subject sess on (sess.customer_id,sess.channel,sess.scope_id,sess.kind,sess.id,sess.sn,sess.epoch)=(9017,'dtc',r.scope_id,'session',r.session_id,card.sn,r.actor_epoch)
join hi.utterance_source a on (a.customer_id,a.channel,a.scope_id,a.receipt_id,a.kind,a.state)=(9017,'dtc',r.scope_id,r.id,'text','ready')
join public.hommio_event reply on (reply.customer_id,reply.channel,reply.sn,reply.name,reply.properties->>'turn_id')=(r.customer_id,r.channel,card.sn,'quikr_turn_reply',r.origin_action_ref)
where r.customer_id=9017 and r.channel='dtc' and r.source_kind='quikr_original' and r.environment='demo';
"""
rows=json.loads(subprocess.check_output(['/private/tmp/hommio-p0a-db','-v','sn='+proof['sn']],input=query.encode()))
assert len(rows)==len(proof['ops'])==(5 if needs else 4)
lookup={r['receipt']:r for r in rows}
actors={}
for op in proof['ops']:
    row=lookup[op['receipt']]
    assert [u['use'] for u in row['uses']]==['analysis','archive'] and row['bytesMatch'] and row['durationAtMost24Hours']
    assert row['turn']==op['turn'] and row['reply']==op['reply']
    assert actors.setdefault(op['actor'],row['session'])==row['session']
assert len(set(actors.values()))==(2 if needs else 3)
if needs:
    select_signals = """select jsonb_agg(jsonb_build_object('receipt',r.id,'interpretation',i.id,'use',i.receipt_use_id,'state',i.state,'intent',i.payload->>'intent','session',r.session_id,'object',i.payload->'objectId','revision',i.payload->'objectRevision','run',i.run_id,'rule',d.version,'inputMatches',i.input_digest=r.digest,'specMatches',i.processor_spec_digest=d.rule_hash,'sourceUnit',s.kind) order by r.occurred_at)
    from hi.interpretation i join hi.receipt r on (r.customer_id,r.channel,r.scope_id,r.id)=(i.customer_id,i.channel,i.scope_id,i.receipt_id)
    join hi.definition d on (d.customer_id,d.channel,d.scope_id,d.id)=(i.customer_id,i.channel,i.scope_id,i.definition_id)
    join hi.subject s on (s.customer_id,s.channel,s.scope_id,s.id)=(r.customer_id,r.channel,r.scope_id,r.primary_subject)
    where s.customer_id=9017 and s.channel='dtc' and s.sn=:'sn' and d.code='explicit_need';"""
    signals=json.loads(subprocess.check_output(['/private/tmp/hommio-p0a-db','-v','sn='+proof['sn']],input=select_signals.encode()))
    assert [v['state'] for v in signals]==['resolved','resolved','retracted','retracted','unknown']
    assert [v['intent'] for v in signals]==['ready_to_reorder','needs_guidance','ready_to_reorder','needs_guidance',None]
    for sig in signals:
        row=lookup[sig['receipt']]
        assert row['session']==sig['session'] and sig['inputMatches'] and sig['specMatches']
        row['interpretation']=sig
(here/(prefix+'-audit.json')).write_text(json.dumps(dict(at=datetime.now(timezone.utc).isoformat(),sn=proof['sn'],rows=rows),indent=2)+'\n')
print(len(rows),'unique turns;',len(actors),'conversations; original, analysis use and reply matched.')
