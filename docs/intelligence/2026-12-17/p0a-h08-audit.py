"""Cross-check the three browser turns against the original event, source uses and private results."""
from pathlib import Path
import json
import subprocess

root=Path(__file__).resolve().parent
proof=json.loads((root/'p0a-h08-browser.json').read_text())
check="""select jsonb_build_object('turn',r.origin_action_ref,'receipt',r.id,'reply',ev.id,
 'uses',(select jsonb_agg(u.purpose order by u.purpose) from hi.receipt_use u where
 (u.customer_id,u.channel,u.scope_id,u.receipt_id)=(r.customer_id,r.channel,r.scope_id,r.id)),
 'session',r.session_id,'trace',t.id,'model',t.model_id,'objects',t.candidate_count,'applicable',t.applicable_content_ids,
 'rankings',t.rankings,'elapsedMs',t.elapsed_ms,'unit',s.kind)
 from hi.receipt r join hi.subject s on (s.customer_id,s.channel,s.scope_id,s.id,s.sn)=(r.customer_id,r.channel,r.scope_id,r.primary_subject,:'sn')
 join public.hommio_event ev on (ev.customer_id,ev.channel,ev.sn,ev.name,ev.properties->>'turn_id')=
 (r.customer_id,r.channel,s.sn,'quikr_turn_reply',r.origin_action_ref)
 left join hi.retrieval t on (t.customer_id,t.channel,t.scope_id,t.receipt_id,t.strategy_version)=
 (r.customer_id,r.channel,r.scope_id,r.id,'fragment-rrf/v1')
 where (r.customer_id,r.channel,r.environment,r.source_kind)=(9017,'dtc','demo','quikr_original') order by r.occurred_at,r.id;"""
def db(q):
    return subprocess.check_output(['/private/tmp/hommio-p0a-db','-v','sn='+proof['card']],input=q.encode()).decode().strip()
rows=[json.loads(line) for line in db(check).splitlines()]
assert len(rows)==3
for row,turn in zip(rows,proof['results']):
    assert all(row[key]==turn[key] for key in ('receipt','reply','session','turn'))
    assert row['trace']==turn.get('trace') and row['unit']=='card' and row['uses']==['analysis','archive']
    if row['trace']:
        assert row['applicable']==[] and row['objects']==len(set(row['rankings']['hybrid']))==len(row['rankings']['hybrid'])
assert [r['objects'] for r in rows]==[1,2,None]
state=json.loads(db("""select jsonb_build_object('vectors',(select count(*) from hi.embedding),
 'publicCorpus',(select count(*) from hi.shadow_embedding where customer_id=9017 and channel='dtc'),
 'storedNeedTable',to_regclass('hi.need_vector'),'semanticProductInventoryKnown',(select count(*) from hi.shadow_product_document p join hi.object_revision r
 on (r.customer_id,r.channel,r.scope_id,r.object_id,r.revision)=(p.customer_id,p.channel,p.scope_id,p.object_id,p.object_revision)
 where r.published_fields->>'inventory' is not null),
 'retrievalVectorColumns',(select count(*) from information_schema.columns where table_schema='hi' and table_name='retrieval' and udt_name='vector'));"""))
assert state['vectors']==state['publicCorpus']==5 and state['storedNeedTable'] is None and state['retrievalVectorColumns']==0
(root/'p0a-h08-audit.json').write_text(json.dumps({'card':proof['card'],'checked':rows,'catalog':state},indent=2)+'\n')
print(state)
