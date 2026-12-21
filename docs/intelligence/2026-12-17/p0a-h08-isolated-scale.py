"""Run only synthetic H08 fixtures in their own resource-limited offline PostgreSQL container."""
import json
import subprocess
import time
import uuid
from pathlib import Path

here=Path(__file__).resolve().parent
docker=['docker','--host','unix:///Users/markbai/.colima/h02t/docker.sock']
name='hommio-h08-scale-'+uuid.uuid4().hex[:12]
image='public.ecr.aws/supabase/postgres:17.11.0.004'
# No worker, app data, published port or shared volume. Do not fetch an image from a registry.
start=['run','--rm','--pull','never','--detach','--name',name,'--network','none','--memory','960m',
       '--memory-swap','960m','--cpus','0.75','--pids-limit','64','--user','postgres','--entrypoint','sh',
       image,'-ec','initdb -D /tmp/h08db --no-locale >/dev/null && exec postgres -D /tmp/h08db -k /tmp -c listen_addresses= -c shared_buffers=48MB']
subprocess.run(docker+start,check=True,stdout=subprocess.DEVNULL)
try:
    for _ in range(45):
        ready=subprocess.run(docker+['exec',name,'pg_isready','-h','/tmp','-q'],capture_output=True)
        if ready.returncode==0: break
        time.sleep(1)
    else: raise RuntimeError('Offline database did not start')
    psql=docker+['exec','-i',name,'psql','-h','/tmp','-U','postgres','-d','postgres','-XqAt','-v','ON_ERROR_STOP=1']
    subprocess.run(psql,input=b'create extension vector;',check=True)
    version=subprocess.check_output(psql,input=b"select extversion from pg_extension where extname='vector';").decode().strip()
    assert version=='0.8.2'
    script=(here/'p0a-h08-scale.sql').read_bytes()
    for size in (8000,500000):
        raw=subprocess.check_output(psql+['-v',f'rows={size}','-v','partitioned=true'],input=script,timeout=1500)
        result=json.loads(raw)
        assert result['rows']==size and result['hashPartitions']==16 and all(s['actual_hnsw'] for s in result['strata'])
        result.update(pgvector=version,environment='separate offline container',memoryMiB=960,cpuLimit=0.75)
        (here/f'p0a-h08-partitioned-{size}.json').write_text(json.dumps(result,indent=2)+'\n')
        print(size,[(s['eligible'],s['recall_at_10']) for s in result['strata']],flush=True)
finally:
    subprocess.run(docker+['stop','-t','5',name],stdout=subprocess.DEVNULL,check=False)
