"""Recover official Storage metadata and a file-volume backup into a new local database and volume."""
import hashlib
import importlib.util
import json
import os
import subprocess
import tempfile
import time
import uuid
from datetime import datetime,timezone
from pathlib import Path
from urllib.parse import urlsplit,urlunsplit

here=Path(__file__).resolve().parent
spec=importlib.util.spec_from_file_location('stack',here/'exit-local-stack.py')
stack=importlib.util.module_from_spec(spec)
spec.loader.exec_module(stack)
env, docker = stack.env,stack.docker
prefix=uuid.uuid4().hex[:10]
new_db='h02t_archive_'+prefix
new_volume='h02t_archive_files_'+prefix
new_api='h02t_archive_api_'+prefix
bucket='restore-'+prefix
source='supabase_storage_h02t-private'
pg='supabase_db_h02t-private'
keypath=bucket+'/question.wav'
payload=b'RIFF'+(40).to_bytes(4,'little')+b'WAVEfmt '+bytes.fromhex('1000000001000100401f0000803e000002001000')+b'data'+(4).to_bytes(4,'little')+bytes(4)
result={'utc':datetime.now(timezone.utc).isoformat(),'db':new_db,'checks':{}}


def check(label,actual,expected):
    result['checks'][label]={'actual':actual,'expected':expected,'passed':actual==expected}
    (here/'exit-local-storage-restore-result.json').write_text(json.dumps(result,indent=2)+'\n')
    assert actual==expected,label


def run(args,body=None):
    p=subprocess.run(docker+args,input=body,capture_output=True,env=env,timeout=80)
    if p.returncode:
        raise RuntimeError('local command '+args[0]+' exited '+str(p.returncode)+': '+p.stderr.decode()[-330:])
    return p.stdout


def local_metadata(db):
    data=run(['exec','-i',pg,'psql','-XqAt','-U','supabase_admin','-d',db,'-v','ON_ERROR_STOP=1'],(
       "select id||'|'||version from storage.objects where bucket_id='"+bucket+"' and name='question.wav'").encode())
    return data.decode().strip()


def main():
    info=json.loads(run(['inspect',source]))[0]
    network=list(info['NetworkSettings']['Networks'])
    assert network==['h02t-private-stack']
    src=next(m for m in info['Mounts'] if m['Destination']=='/mnt')
    assert src['Type']=='volume' and src['Name']==source
    code,_=stack.call('POST','/storage/v1/bucket',stack.service,body={'id':bucket,'name':bucket,'public':False});check('private synthetic source created',code,200)
    created_volume=created_api=False
    try:
        code,_=stack.call('POST','/storage/v1/object/'+keypath,stack.service,body=payload,audio=True)
        check('original uploaded',code,200)
        original=local_metadata('postgres')
        check('original version pinned',len(original.split('|'))==2,True)
        # This run owns the only writer; seal the test bucket for the entire backup.
        dump=run(['exec',pg,'pg_dump','-U','supabase_admin','-d','postgres','--format=custom','-n','extensions','-n','storage','-n','auth'])
        run(['volume','create',new_volume]);created_volume=True
        image=info['Config']['Image']
        run(['run','--rm','--network','none','--user','0','--entrypoint','/bin/sh',
             '-v',source+':/source:ro','-v',new_volume+':/recover',image,'-ec',
             'set -o pipefail; tar -cf - -C /source . | tar -xf - -C /recover'])
        check('version stable across database and file backup',local_metadata('postgres'),original)
        check('delete source test file',stack.call('DELETE','/storage/v1/object/'+keypath,stack.service)[0],200)
        check('source no longer serves it',stack.call('GET','/storage/v1/object/'+keypath,stack.service)[0] in (400,404),True)
        run(['exec',pg,'createdb','-U','supabase_admin','-T','template0',new_db])
        run(['exec','-i',pg,'pg_restore','-U','supabase_admin','--exit-on-error','-d',new_db],dump)
        check('recovered metadata has exact original ID and storage version',local_metadata(new_db),original)
        config={}
        for item in info['Config']['Env']:
            name,_,value=item.partition('=')
            if name.endswith('DATABASE_URL') or name=='DATABASE_URL':
                u=urlsplit(value)
                assert u.hostname in (pg,'db') and u.path=='/postgres'
                value=urlunsplit((u.scheme,u.netloc,'/'+new_db,u.query,''))
            config[name]=value
        assert 'DATABASE_URL' in config
        with tempfile.TemporaryDirectory(dir=stack.root) as tmp:
            path=Path(tmp)/'env'
            with open(path,'x',opener=lambda n,flags:os.open(n,flags,0o600)) as file:
                for name,val in config.items():
                    assert '\n' not in val
                    file.write(name+'='+val+'\n')
            run(['run','-d','--name',new_api,'--network',network[0],'--env-file',str(path),'-v',new_volume+':/mnt',image])
            created_api=True
        script="""const token=await new Response(process.stdin).text(); const r=await fetch('http://127.0.0.1:5000/object/"""+keypath+"""',{headers:{authorization:'Bearer '+token,apikey:token}}); console.log(r.status,require('crypto').createHash('sha256').update(Buffer.from(await r.arrayBuffer())).digest('hex'))"""
        for _ in range(40):
            try:
                output=run(['exec','-i',new_api,'node','-e','(async()=>{'+script+'})().catch(()=>process.exit(1))'],stack.service.encode()).decode().strip()
                if output.startswith('200 '):break
            except RuntimeError:output='startup'
            time.sleep(.25)
        check('second Storage service serves pinned original after primary deletion',output,'200 '+hashlib.sha256(payload).hexdigest())
    finally:
        if created_api:run(['rm','-f',new_api])
        if created_volume:run(['volume','rm',new_volume])
        stack.call('DELETE','/storage/v1/object/'+keypath,stack.service)
        stack.call('DELETE','/storage/v1/bucket/'+bucket,stack.service)
    print('Storage physical recovery checks',len(result['checks']))


if __name__=='__main__':main()
