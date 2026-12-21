"""Restore the isolated application's public and hi schemas to a new private database.
Auth is structure plus user IDs only. No login secrets, storage objects or cron jobs are restored.
"""
import json
import subprocess
import sys
import re
import uuid
from datetime import datetime, timezone
from pathlib import Path

here = Path(__file__).resolve().parent
prefix = ['docker', '--host', 'unix:///Users/markbai/.colima/h02t/docker.sock',
          'exec', '-i', 'supabase_db_h02t-handson']
target = 'p0a_renewal_restore_' + uuid.uuid4().hex

def run(args, payload=b''):
    result = subprocess.run(prefix + args, input=payload, capture_output=True, timeout=120)
    if result.returncode:
        # Report PostgreSQL diagnostics, without echoing dumped data or COPY rows.
        errors = [x for x in result.stderr.decode(errors='replace').splitlines()
                  if 'ERROR:' in x or 'FATAL:' in x]
        raise RuntimeError(errors[:2])
    return result.stdout

def sql(db, statement):
    return run(['psql', '-XqAt', '-v', 'ON_ERROR_STOP=1', '-U', 'supabase_admin', '-d', db],
               statement.encode()).decode().strip()

def dump(*args):
    return run(['pg_dump', '-U', 'supabase_admin', '-d', 'postgres', '-Fc', *args])

def restore(archive, existing_public=False):
    if existing_public:
        # vector already resides in public. Skip only CREATE SCHEMA public,
        # retaining the archive's objects, ACLs and comments.
        listing = run(['pg_restore','--list'],archive).splitlines()
        included = [line for line in listing if b' SCHEMA - public ' not in line]
        assert len(listing)==len(included)+1
        toc = '/tmp/'+target+'.toc'
        try:
            run(['tee',toc],b'\n'.join(included)+b'\n')
            run(['pg_restore','-L',toc,'--exit-on-error','-U','supabase_admin','-d',target],archive)
        finally:
            run(['unlink',toc])
        return
    run(['pg_restore', '--exit-on-error', '-U', 'supabase_admin', '-d', target], archive)

source = 'postgres'
auth_schema = dump('-n', 'auth', '--schema-only')
application = dump('-n', 'public', '-n', 'hi')
ids = sql(source, "select format('insert into auth.users(id) values (%L);',id) from auth.users")
browser = json.loads((here/'p0a-list-renewal-browser.json').read_text())
sn = browser['sn']
assert re.fullmatch('DEMO-P0A-PURPOSE-[0-9A-Z]{1,16}',sn)
check = f"""select jsonb_build_object('activeCount',public.hommio_list_evidence_by_sn(9017,'dtc','DEMO-P0A-QA',null)->'result',
'interrupted',public.hommio_list_evidence_by_sn(9017,'dtc','{sn}',null)->>'coverage',
'wrongBrand',public.hommio_list_evidence_by_sn(9018,'dtc','DEMO-P0A-QA',null) is null,
'anonCanRead',has_function_privilege('anon','public.hommio_list_evidence_by_sn(bigint,text,text,timestamptz)','execute'),
'serviceCanRead',has_function_privilege('service_role','public.hommio_list_evidence_by_sn(bigint,text,text,timestamptz)','execute'),
'lineage', (select count(*) from hi.lineage),
'restoredFunctions',(select count(*) from pg_proc where proname in ('valid_list_feature','refresh_list_count','hommio_list_evidence','publish_list_checkpoint_count','hommio_demo_recipe_list_report')));"""
audio_mode = '--audio-session' in sys.argv
if audio_mode:
    audio_proof=json.loads((here/'p0a-quikr-audio-session.json').read_text())
    audio_id=str(uuid.UUID(audio_proof['receipt']))
    audio_card=audio_proof['sn']
    assert re.fullmatch('DEMO-P0A-PURPOSE-Q[0-9A-Z]{1,15}',audio_card)
    audio_query=f'''select jsonb_build_object('session',r.session_id,'bytes',a.byte_count,'digest',encode(a.digest,'hex'),'version',a.object_version,
     'uses',(select jsonb_agg(purpose order by purpose) from hi.receipt_use where receipt_id=r.id),'event',e.id,'transcription',e.properties->>'transcription_state')
     from hi.receipt r join hi.utterance_source a on a.receipt_id=r.id join public.hommio_event e on e.id=r.id where r.id='{audio_id}' ;'''
    audio_before=json.loads(sql(source,audio_query))
    assert audio_before['uses']==['analysis','archive'] and audio_before['digest']==audio_proof['audit']['digest'] and audio_before['transcription']=='unavailable'
h08_mode = '--h08' in sys.argv
if h08_mode:
    catalog_query = '''select jsonb_agg(jsonb_build_array(scope_id,id,object_id,object_revision,model_id,
      encode(content_hash,'hex'),encode(extensions.digest(vec::text,'sha256'),'hex')) order by scope_id,id,model_id)
      from hi.shadow_embedding where customer_id=9017 and channel='dtc' and scope_id='81196562-ac21-40b1-a328-ab0d48025405'
    '''
    catalog_before=json.loads(sql(source,catalog_query))
    assert len(catalog_before)==5
    trace_ids=[r['trace'] for r in json.loads((here/'p0a-h08-browser.json').read_text())['results'] if r.get('trace')]
    assert len(trace_ids)==2
    trace_refs=",".join("'"+str(uuid.UUID(t))+"'" for t in trace_ids)
    trace_query="select jsonb_agg(to_jsonb(r) order by id) from hi.retrieval r where customer_id=9017 and id in ("+trace_refs+")"
    trace_before=json.loads(sql(source,trace_query))
    assert len(trace_before)==2 and all(t['applicable_content_ids']==[] for t in trace_before)
    h08_cases=['p0a-h08-title-check.sql','p0a-h08-corpus-check.sql','p0a-h08-boundaries.sql','p0a-h08-guidance-check.sql','p0a-h08-chunk-check.sql','p0a-h08-trace-check.sql']
quikr_mode = '--quikr' in sys.argv
stock_mode = '--stock' in sys.argv
if stock_mode:
    stock_card = json.loads((here/'p0a-stock-browser.json').read_text())['sn']
    assert re.fullmatch('DEMO-P0A-STOCK-[A-Z0-9]{1,14}',stock_card)
    stock_query = f"select public.hommio_survey_declarations_by_sn(9017,'dtc','{stock_card}',null)->'stock'"
    stock_before = json.loads(sql(source,stock_query))
    assert len(stock_before)==1 and stock_before[0]['state']=='ready_to_restock'
if quikr_mode:
    turn_card=json.loads((here/'p0a-quikr-needs-browser.json').read_text())['sn']
    assert re.fullmatch('DEMO-P0A-PURPOSE-Q[A-Z0-9]{1,15}',turn_card)
    intent_query = f"select jsonb_agg(jsonb_build_array(r.origin_action_ref,r.session_id,i.id,i.state,i.payload,i.run_id) order by i.id) from hi.interpretation i join hi.receipt r on (r.customer_id,r.channel,r.scope_id,r.id)=(i.customer_id,i.channel,i.scope_id,i.receipt_id) join hi.subject s on (s.customer_id,s.channel,s.scope_id,s.id)=(r.customer_id,r.channel,r.scope_id,r.primary_subject) where s.customer_id=9017 and s.channel='dtc' and s.sn='{turn_card}'"
    intent_before=json.loads(sql(source,intent_query))
    assert len(intent_before)==5
before = json.loads(sql(source,check))
sql(source,'create database '+target+' template template0')
try:
    sql(source,'revoke connect on database '+target+' from public')
    sql(target,'create schema extensions; create extension pgcrypto with schema extensions; create extension "uuid-ossp" with schema extensions; create extension vector with schema public;')
    restore(auth_schema)
    sql(target,ids)
    restore(application, existing_public=True)
    after = json.loads(sql(target,check))
    assert before == after and after['activeCount'] is not None and after['interrupted']=='unknown'
    assert after['wrongBrand'] and not after['anonCanRead'] and after['serviceCanRead'] and after['restoredFunctions']==5
    # Only this new synthetic submission uses the temporary key. No historical originals are decrypted.
    sql(target,"create schema vault; create extension supabase_vault with schema vault; select vault.create_secret(encode(extensions.gen_random_bytes(32),'hex'),'quikr-demo-9017-v1');")
    sql(target,(here/'p0a-list-renewal-check.sql').read_text())
    sql(target,(here/'p0a-list-renewal-recipe-check.sql').read_text())
    if audio_mode:
        assert json.loads(sql(target,audio_query))==audio_before
        run(['psql','-XqAt','-v','ON_ERROR_STOP=1','-v','card='+audio_card,'-U','supabase_admin','-d',target],
            (here/'p0a-quikr-audio-session-check.sql').read_bytes())
    if h08_mode:
        assert json.loads(sql(target,catalog_query))==catalog_before
        assert json.loads(sql(target,trace_query))==trace_before
        for case in h08_cases:
            sql(target,(here/case).read_text())
    if quikr_mode:
        assert json.loads(sql(target,intent_query))==intent_before
        test_card='DEMO-P0A-PURPOSE-Q'+uuid.uuid4().hex[:8].upper()
        quikr_cases=['p0a-purpose-set-fixture','p0a-quikr-session-fixture','p0a-quikr-session-check','p0a-quikr-session-barriers','p0a-quikr-intent-check','p0a-quikr-needs-flow','p0a-quikr-queue-failure']
        for case in quikr_cases:
            run(['psql','-XqAt','-v','ON_ERROR_STOP=1','-v','card_sn='+test_card,'-U','supabase_admin','-d',target],(here/(case+'.sql')).read_bytes())
    if stock_mode:
        assert json.loads(sql(target,stock_query))==stock_before
        run(['psql','-XqAt','-v','ON_ERROR_STOP=1','-v','card_sn='+stock_card,'-U','supabase_admin','-d',target],
            (here/'p0a-stock-check.sql').read_bytes())
finally:
    sql(source,'drop database '+target)
data={'at':datetime.now(timezone.utc).isoformat(),'restoredSchemas':['hi','public'],'externalAuth':'schema and IDs only',
      'vault':'new temporary test key only; no historical decryption tested','compared':after,'replayed':['p0a-list-renewal-check.sql','p0a-list-renewal-recipe-check.sql'],'browserCard':sn}
if stock_mode:
    data.update(stockCard=stock_card,stockMatched=True,stockEvidence=stock_before[0]['evidenceId'])
    data['replayed'].append('p0a-stock-check.sql')
if quikr_mode:
    data.update(quikrCard=turn_card,interpretationsCompared=len(intent_before),quikrCases=quikr_cases)
if h08_mode:
    data.update(catalogEmbeddingsCompared=len(catalog_before),rankingTracesCompared=len(trace_before),h08Checks=h08_cases)
if audio_mode:
    data.update(audioReceipt=audio_id,audioMetadataMatched=True,audioBinaryRestored=False)
    data['replayed'].append('p0a-quikr-audio-session-check.sql')
(here/('p0a-quikr-audio-session-restore.json' if audio_mode else 'p0a-h08-restore.json' if h08_mode else 'p0a-quikr-session-restore.json' if quikr_mode else 'p0a-stock-restore.json' if stock_mode else 'p0a-list-renewal-restore.json')).write_text(json.dumps(data,indent=2)+'\n')
print(after)
