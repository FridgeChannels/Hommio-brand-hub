"""Rehearse one engineering receipt's physical Storage recovery. Never mounts a production volume."""
import hashlib
import base64
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile
import time
from urllib.parse import urlsplit,urlunsplit
import uuid

HERE=Path(__file__).resolve().parent
DOCKER=['docker','--host','unix:///Users/markbai/.colima/h02t/docker.sock']
DB='supabase_db_h02t-handson'
STORAGE='supabase_storage_h02t-handson'
NETWORK='h02t-handson-net'
BUCKET='quikr-originals-local'
suffix=uuid.uuid4().hex
database='p0a_audio_restore_'+suffix
reader='p0a-audio-reader-'+suffix
volume='p0a-audio-volume-'+suffix


def docker(*args,data=None):
    res=subprocess.run(DOCKER+list(args),input=data,stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=90)
    if res.returncode:
        # Do not log connection strings, credentials, or pg_dump COPY rows.
        errors=[line for line in res.stderr.decode(errors='replace').splitlines() if 'ERROR:' in line]
        raise RuntimeError(f'{args[0]} {res.returncode}: '+str(errors[:1]))
    return res.stdout


def sql(db,query):
    return docker('exec','-i',DB,'psql','-U','supabase_admin','-d',db,'-XqAt','-v','ON_ERROR_STOP=1',data=query.encode()).decode().strip()


def dump(*args):
    return docker('exec',DB,'pg_dump','-U','supabase_admin','-d','postgres','-Fc',*args)


def info(name):
    return json.loads(docker('inspect',name))[0]


def json_column_copy(table,condition):
    # COPY skips generated columns and preserves timestamps, metadata and the provider's version ID.
    assert table in ('objects','buckets')
    cols=sql('postgres',f"""select string_agg(quote_ident(column_name),',' order by ordinal_position)
    from information_schema.columns where table_schema='storage' and table_name='{table}' and is_generated='NEVER'""")
    payload=sql('postgres',f"copy (select {cols} from storage.{table} where {condition}) to stdout")
    assert payload and '\n' not in payload
    sql(database,f'copy storage.{table}({cols}) from stdin;\n'+payload+'\n\\.\n')


def download(container,key,role):
    script="""(async()=>{const k=process.env[process.argv[2]],r=await fetch('http://127.0.0.1:5000/object/authenticated/'+process.argv[1],
    {headers:{apikey:k,Authorization:'Bearer '+k}});const b=Buffer.from(await r.arrayBuffer());
    console.log(JSON.stringify({status:r.status,bytes:b.length,contentType:r.headers.get('content-type'),digest:require('node:crypto').createHash('sha256').update(b).digest('hex')}))})()"""
    return json.loads(docker('exec',container,'node','-e',script,BUCKET+'/'+key,role))


def run():
    proof=json.loads((HERE/'p0a-quikr-audio-session.json').read_text())
    receipt=str(uuid.UUID(proof['receipt']))
    assert re.fullmatch('DEMO-P0A-PURPOSE-Q[A-Z0-9]+',proof['sn'])
    src=json.loads(sql('postgres',f"""select jsonb_build_object('key',a.object_key,'version',a.object_version,'id',o.id,'bytes',a.byte_count,
    'digest',encode(a.digest,'hex'),'session',r.session_id,'archived',o.archived_at,'private',not b.public)
    from hi.utterance_source a join hi.receipt r on (r.customer_id,r.channel,r.scope_id,r.id)=(a.customer_id,a.channel,a.scope_id,a.receipt_id)
    join hi.subject c on (c.customer_id,c.channel,c.scope_id,c.id)=(r.customer_id,r.channel,r.scope_id,r.primary_subject)
    join storage.objects o on (o.bucket_id,o.name,o.version)=('{BUCKET}',a.object_key,a.object_version)
    join storage.buckets b on b.id=o.bucket_id where (c.customer_id,c.sn,r.environment,a.receipt_id,a.kind,a.state)=
    (9017,'{proof['sn']}','demo','{receipt}','audio','ready')"""))
    assert src['private'] and src['archived'] is None and src['session']==proof['audit']['session']
    assert src['bytes']==proof['audit']['bytes'] and src['digest']==proof['audit']['digest']
    key=src['key']
    assert key=='9017/81196562-ac21-40b1-a328-ab0d48025405/'+receipt
    version=str(uuid.UUID(src['version']))
    storage=info(STORAGE)
    assert list(storage['NetworkSettings']['Networks'])==[NETWORK]
    mount,=[m for m in storage['Mounts'] if m['Destination']=='/mnt']
    assert mount['Name']==STORAGE
    env=dict(line.split('=',1) for line in storage['Config']['Env'])
    assert env['STORAGE_BACKEND']=='file' and env['FILE_STORAGE_BACKEND_PATH']=='/mnt'
    assert storage['Config']['Image']=='public.ecr.aws/supabase/storage-api:v1.79.36'
    relative='/'.join([env['TENANT_ID'],env['GLOBAL_S3_BUCKET'],BUCKET,key,version])
    assert re.fullmatch(r'[a-zA-Z0-9/-]+',relative)
    # The installed database image uses busybox tar, which does not preserve xattrs.
    # Keep the exact versioned payload plus Storage file attributes in one in-memory backup.
    def file_tool(mount_spec,script,data=None):
        return docker('run','--rm','-i','--pull','never','--network','none','--memory','96m','--cpus','0.5',
             '--mount',mount_spec,'--entrypoint','python3',storage['Config']['Image'],'-c',script,'/mnt/'+relative,data=data)
    archive=file_tool(f'type=volume,src={STORAGE},dst=/mnt,readonly',"""import base64,json,os,stat,sys
p=sys.argv[1]; st=os.lstat(p); assert stat.S_ISREG(st.st_mode)
enc=lambda b:base64.b64encode(b).decode()
with open(p,'rb') as f: body=enc(f.read())
print(json.dumps(dict(body=body,mode=stat.S_IMODE(st.st_mode),attributes={x:enc(os.getxattr(p,x)) for x in os.listxattr(p)})))""")
    payload=json.loads(archive)
    raw=base64.b64decode(payload['body'],validate=True)
    assert len(raw)==src['bytes'] and hashlib.sha256(raw).hexdigest()==src['digest']
    source=download(STORAGE,key,'SERVICE_KEY')
    assert source['status']==200 and source['digest']==src['digest']
    settings={k:v for k,v in env.items() if k not in ('HOSTNAME','PWD','SHLVL')}
    for name in ('DATABASE_URL','VECTOR_DATABASE_URL'):
        old=urlsplit(settings[name])
        assert old.hostname=='db' and old.path=='/postgres'
        settings[name]=urlunsplit(old._replace(path='/'+database))
    # The clone uses only this local user's test keys, only the selected private bucket and one object.
    schema=dump('-n','auth','-n','storage','--schema-only')
    migrations=dump('-t','storage.migrations','--data-only')
    sql('postgres','create database '+database+' template template0')
    created_volume=False
    created_reader=False
    try:
        sql(database,"revoke connect on database "+database+" from public; grant connect on database "+database+" to supabase_storage_admin; create schema extensions; create extension pgcrypto with schema extensions; create extension \"uuid-ossp\" with schema extensions")
        for part in [schema,migrations]:
            docker('exec','-i',DB,'pg_restore','--exit-on-error','-U','supabase_admin','-d',database,data=part)
        json_column_copy('buckets',f"id='{BUCKET}'")
        json_column_copy('objects',f"id='{uuid.UUID(src['id'])}' and bucket_id='{BUCKET}'")
        assert sql(database,f"select count(*) from storage.objects where name='{key}' and version='{version}'")=='1'
        docker('volume','create',volume)
        created_volume=True
        with tempfile.TemporaryDirectory() as tmp:
            config=Path(tmp)/'local.env'
            with open(config,'x',opener=lambda n,f:os.open(n,f,0o600)) as out:
                for k,v in settings.items():
                    assert '\n' not in v and '\r' not in v
                    out.write(k+'='+v+'\n')
            docker('run','--pull','never','-d','--name',reader,'--network',NETWORK,'--memory','192m','--cpus','0.5',
                   '--env-file',str(config),'--mount','type=volume,src='+volume+',dst=/mnt',storage['Config']['Image'])
            created_reader=True
        for _ in range(45):
            ready=subprocess.run(DOCKER+['exec',reader,'node','-e',"fetch('http://127.0.0.1:5000/status').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"],capture_output=True)
            if ready.returncode==0:break
            time.sleep(.5)
        else:raise RuntimeError('Restored Storage not ready')
        missing=download(reader,key,'SERVICE_KEY')
        assert missing['status']>=400 and missing['digest']!=src['digest'],missing['status']
        file_tool('type=volume,src='+volume+',dst=/mnt',"""import base64,json,os,sys
p=sys.argv[1]; record=json.load(sys.stdin); os.makedirs(os.path.dirname(p),mode=0o700,exist_ok=True)
with open(p,'xb') as f: f.write(base64.b64decode(record['body'],validate=True))
os.chmod(p,record['mode'])
for k,v in record['attributes'].items(): os.setxattr(p,k,base64.b64decode(v,validate=True))
assert sorted(os.listxattr(p))==sorted(record['attributes'])""",data=archive)
        restored=download(reader,key,'SERVICE_KEY')
        denied=download(reader,key,'ANON_KEY')
        assert restored==source and restored['bytes']==src['bytes'] and denied['status'] in (400,401,403,404)
        # Decode bytes returned by the restored service, independent of the filesystem archive.
        decoded=docker('exec',reader,'node','-e',"""(async()=>{const r=await fetch('http://127.0.0.1:5000/object/authenticated/'+process.argv[1],{headers:{Authorization:'Bearer '+process.env.SERVICE_KEY}});if(!r.ok)throw Error(r.status);process.stdout.write(Buffer.from(await r.arrayBuffer()))})()""",BUCKET+'/'+key)
        assert decoded==raw
        pcm=subprocess.check_output(['ffmpeg','-v','error','-i','pipe:0','-map','0:a:0','-ar','16000','-ac','1','-f','s16le','pipe:1'],input=decoded)
        assert len(pcm)>3200 and len(pcm)%2==0
        return {'card':proof['sn'],'receipt':receipt,'privateBucket':BUCKET,'objectId':src['id'],'objectVersion':version,'source':source,
          'missingBodyHttp':missing['status'],'restored':restored,'anonymousHttp':denied['status'],'decodedSamples16k':len(pcm)//2,
          'archiveMembers':1,'restoredFileAttributes':sorted(payload['attributes']),'recoveredAt':sql(database,'select clock_timestamp()'),
          'scope':'single engineering recording, private schema and official Storage, no host port'}
    finally:
        if created_reader:docker('rm','-f',reader)
        if created_volume:docker('volume','rm',volume)
        sql('postgres','drop database '+database)


if __name__=='__main__':
    result=run()
    (HERE/'p0a-audio-file-restore.json').write_text(json.dumps(result,indent=2)+'\n')
    print('Verified bytes:',result['restored']['bytes'],'decoded samples:',result['decodedSamples16k'])
