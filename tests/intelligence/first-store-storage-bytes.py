"""Pass synthetic browser audio on stdin. The release SQL and card fixture run inside a rollback."""
import hashlib
import json
import re
import subprocess
import sys
import uuid
from pathlib import Path

root = Path(__file__).resolve().parents[2]
docker = ['docker', '--host', 'unix://'+str(Path.home()/'.colima/h02t/docker.sock'), 'exec', '-i']
psql = docker + ['supabase_db_h02t-handson','psql','-XqAt','-v','ON_ERROR_STOP=1','-U','supabase_admin','-d','postgres']
storage = docker + ['supabase_storage_h02t-handson','node','-e']
folder = root/'supabase/intelligence'
bucket = 'hommio-quikr-originals'
audio = sys.stdin.buffer.read(1048577)
assert 0<len(audio)<=1048576 and audio[:4]==bytes.fromhex('1a45dfa3'), 'Synthetic WebM expected'
sha = hashlib.sha256(audio).hexdigest()
turn = str(uuid.uuid4())
store_key = None

def sql_once(script):
    return subprocess.check_output(psql,input=script,text=True,timeout=15).strip()

def request(method, path, payload=b''):
    code = """(async()=>{const chunks=[];for await(const b of process.stdin)chunks.push(b);
    const method=process.argv[1],key=process.env.SERVICE_KEY;
    const response=await fetch('http://127.0.0.1:5000/'+process.argv[2],{method,
     headers:{apikey:key,Authorization:'Bearer '+key,'Content-Type':'audio/webm'},
     body:method==='POST'?Buffer.concat(chunks):undefined});
    if(!response.ok)throw Error(method+' '+response.status);
    if(method==='GET')process.stdout.write(Buffer.from(await response.arrayBuffer()));
    })().catch(e=>{console.error(e.message);process.exit(1)})"""
    return subprocess.check_output(storage+[code,method,path],input=payload,timeout=15)

# Storage runs in another connection. Commit only the local bucket it must see.
schema = (folder/'first-store/storage.sql').read_text()
insert,check = schema.split('do $$',1)
created = sql_once(insert.replace('do nothing;', 'do nothing returning 1;'))=='1'
proc = None
try:
    sql_once('do $$'+check)
    proc=subprocess.Popen(psql,stdin=subprocess.PIPE,stdout=subprocess.PIPE,text=True,bufsize=1)
    def send(script):
        proc.stdin.write(script+'\n');proc.stdin.flush()
    def output(prefix):
        for line in proc.stdout:
            if line.startswith(prefix):return line[len(prefix):].strip()
        raise RuntimeError('Local SQL did not reach '+prefix)
    scripts=[folder/'first-store/action-permission.sql',folder/'p0a-v1/originals.sql',
             folder/'first-store/quikr.sql', folder/'first-store/audio-turn.sql']
    setup='\n'.join(line for script in scripts for line in script.read_text().splitlines()
                    if line.strip().lower() not in ('begin;','commit;'))
    fixture=(root/'tests/intelligence/first-store-audio.sql').read_text().split('do $test$',1)[0]
    send('begin;\n'+setup+'\n'+fixture)
    params=f"9017,'dtc','DEMO-P0A-COMMERCE','{turn}','{sha}',{len(audio)},'audio/webm',repeat('2',64)"
    send(f"select 'RESERVE '||public.hommio_first_quikr_audio({params},false)::text;")
    pending=json.loads(output('RESERVE '))
    assert pending['state']=='pending'
    store_key=pending['objectKey']
    assert re.fullmatch(r'live/9017/[0-9a-f-]{36}/[0-9a-f-]{36}',store_key)
    request('POST','object/'+bucket+'/'+store_key,audio)
    restored=request('GET','object/authenticated/'+bucket+'/'+store_key)
    assert restored==audio
    send(f"select 'CONFIRM '||public.hommio_first_quikr_audio({params},true)::text;")
    saved=json.loads(output('CONFIRM '))
    assert saved['state']=='ready' and saved['receiptId']==pending['receiptId']
    final=f"public.hommio_first_quikr_final(9017,'dtc','DEMO-P0A-COMMERCE','{turn}',repeat('2',64),'Find my coupons')"
    send("select 'FINAL '||"+final+"::text;")
    assert json.loads(output('FINAL '))=={'state':'ready'}
    send("select hi.publish_first_quikr_needs(25);")
    receipt=str(uuid.UUID(saved['receiptId']))
    send(f"select 'RESULT '||(payload->>'intent') from hi.interpretation where receipt_id='{receipt}';")
    assert output('RESULT ')=='view_wallet'
    send('rollback;\n\\q')
    assert proc.wait(timeout=10)==0
    print(json.dumps({'bucket':bucket,'bytes':len(audio),'matched':True,'receipt':saved['receiptId'],'intent':'view_wallet','rolledBack':True}))
finally:
    if proc and proc.poll() is None:
        proc.stdin.close();proc.wait(timeout=10)
    if store_key:
        request('DELETE','object/'+bucket+'/'+store_key)
    if created:
        request('DELETE','bucket/'+bucket)
