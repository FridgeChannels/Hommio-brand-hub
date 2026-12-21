"""Attach the official Storage service to the already-running, loopback-only demo stack."""
import json
import os
from pathlib import Path
import subprocess
import tempfile
from urllib.parse import quote, urlsplit, urlunsplit

docker = ['docker','--host','unix:///Users/markbai/.colima/h02t/docker.sock']
name = 'supabase_storage_h02t-handson'
net = 'h02t-handson-net'
def run(*args):
    return subprocess.check_output(docker+list(args),text=True)
def info(container):
    return json.loads(run('inspect',container))[0]
def env(state):
    return dict(item.split('=',1) for item in state['Config']['Env'])

gateway = info('supabase_kong_h02t-handson')
assert list(gateway['NetworkSettings']['Networks'])==[net]
assert all(p['HostIp']=='127.0.0.1' for ports in gateway['NetworkSettings']['Ports'].values() if ports for p in ports)
if name in run('ps','--format','{{.Names}}').splitlines():
    assert list(info(name)['NetworkSettings']['Networks'])==[net]
else:
    source = info('supabase_storage_h02t-private')
    db = info('supabase_db_h02t-handson')
    assert list(db['NetworkSettings']['Networks'])==[net]
    assert source['Config']['Image']=='public.ecr.aws/supabase/storage-api:v1.79.36'
    config = env(source)
    keys=json.loads(Path('/private/tmp/hommio-hi-pg17.ZlBOiyin/stack-runtime/manual-card/local-keys.json').read_text())
    for key in ('DATABASE_URL','VECTOR_DATABASE_URL'):
        url=urlsplit(config[key])
        assert url.hostname=='supabase_db_h02t-private' and url.path=='/postgres'
        config[key]=urlunsplit((url.scheme,url.username+':'+quote(env(db)['POSTGRES_PASSWORD'],safe='')+'@db:5432',url.path,url.query,''))
    config.update(AUTH_JWT_SECRET=env(db)['JWT_SECRET'],ANON_KEY=keys['ANON_KEY'],SERVICE_KEY=keys['SERVICE_ROLE_KEY'],
                  S3_PROTOCOL_ENABLED='false',VECTOR_ENABLED='false',VECTOR_STORE_MIGRATIONS_ENABLED='false',
                  ENABLE_IMAGE_TRANSFORMATION='false',IMAGE_TRANSFORMATION_ENABLED='false',IMGPROXY_URL='http://127.0.0.1:1')
    for key in ('S3_PROTOCOL_ACCESS_KEY_ID','S3_PROTOCOL_ACCESS_KEY_SECRET','JWT_JWKS'):
        config.pop(key,None)
    with tempfile.TemporaryDirectory() as tmp:
        file=Path(tmp)/'storage.env'
        with open(file,'x',opener=lambda n,f:os.open(n,f,0o600)) as target:
            for key,val in config.items():
                assert '\n' not in val and '\r' not in val
                target.write(key+'='+val+'\n')
        run('run','-d','--name',name,'--network',net,'--network-alias','storage','--restart','unless-stopped',
            '--env-file',str(file),'--mount','type=volume,src='+name+',dst=/mnt',source['Config']['Image'])
print('Local Storage attached to '+net+' without a published host port')
