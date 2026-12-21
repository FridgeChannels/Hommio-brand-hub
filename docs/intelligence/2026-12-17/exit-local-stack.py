"""Check local Supabase Auth, private Storage, recovery and installed candidate ACLs."""
import hashlib
import importlib.util
import io
import json
import os
import re
import secrets
import subprocess
import tempfile
import uuid
import wave
from datetime import datetime,timezone
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import ProxyHandler, Request, build_opener

here=Path(__file__).resolve().parent
spec=importlib.util.spec_from_file_location('drill',here/'local-database-drill.py')
drill=importlib.util.module_from_spec(spec)
spec.loader.exec_module(drill)
root=Path(json.loads((here/'local-drill-result.json').read_text())['runtime'])/'stack-runtime'
assert root.parent.parent == Path('/private/tmp') and root.parent.name.startswith('hommio-hi-pg17.')
env={'PATH':os.environ['PATH'],'HOME':str(root),'DOCKER_HOST':'unix:///Users/markbai/.colima/h02t/docker.sock',
     'DOCKER_CONFIG':str(root/'docker'),'SUPABASE_TELEMETRY_DISABLED':'1','CI':'1'}
docker=['docker','--host',env['DOCKER_HOST']]
prefix='supabase_'
project='h02t-private'
result={'utc':datetime.now(timezone.utc).isoformat(),'project':project,'checks':{}}
report=here/'exit-local-stack-result.json'


def check(name,value,expected):
    result['checks'][name]={'actual':value,'expected':expected,'passed':value==expected}
    report.write_text(json.dumps(result,indent=2)+'\n')
    if value!=expected:raise ValueError(name)


def cmd(args):
    return subprocess.check_output(args,env=env,text=True,stderr=subprocess.PIPE).strip()


def db(sql):
    return subprocess.run(docker+['exec','-i','supabase_db_'+project,'psql','-XqAt','-v','ON_ERROR_STOP=1','-U','postgres','-d','postgres'],
                          input=sql,text=True,capture_output=True,check=True,env=env).stdout.strip()


services=cmd(docker+['ps','--format','{{.Names}}']).splitlines()
assert set(services)=={prefix+s+'_'+project for s in ['auth','db','kong','rest','storage']}
ports=json.loads(cmd(docker+['inspect','--format','{{json .NetworkSettings.Ports}}','supabase_kong_'+project]))
port=ports['8000/tcp']
assert port==[{'HostIp':'127.0.0.1','HostPort':'58421'}]
url='http://127.0.0.1:58421'
# Never log status credentials or Auth/Storage response tokens.
keys=json.loads(cmd(['supabase','status','--workdir',str(root/'h02tstack'),'-o','json']))
def api_key(name):
    return keys[name] if name in keys else keys[name.lower()]
anon=api_key('ANON_KEY')
service=api_key('SERVICE_ROLE_KEY')
opener=build_opener(ProxyHandler({}))


def call(method,route,key,jwt=None,body=None,audio=False):
    assert route.startswith(('/storage/v1/','/auth/v1/','/rest/v1/'))
    headers={'apikey':key,'Authorization':'Bearer '+(jwt or key)}
    if body is not None:
        headers['Content-Type']='audio/wav' if audio else 'application/json'
        if not audio:body=json.dumps(body).encode()
    request=Request(url+route,data=body,method=method,headers=headers)
    try:
        with opener.open(request,timeout=8) as response:return response.status,response.read()
    except HTTPError as error:return error.code,error.read()


def main():
    result['images']={s:cmd(docker+['inspect','--format','{{.Config.Image}}',s]) for s in sorted(services)}
    check('loopback gateway',port[0]['HostIp'],'127.0.0.1')
    # One isolated local project, no linked ref and no production Auth rows. Install only in this project.
    if db("select to_regnamespace('hi') is null")=='t':
        assert db("select to_regclass('public.hommio_product') is null and to_regclass('auth.users') is not null")=='t'
        db("begin;"+drill.legacy().split(';\n',2)[2]+"commit;")
        for name in ('candidate-public-keys.sql','candidate-foundation.sql','candidate-profile-membership.sql','candidate-delivery.sql','candidate-product-scope-post.sql'):
            db((here/name).read_text())
        db(cmd(['python3',str(here/'render-fact-partitions.py'),'2026-12']))
    result['postgres']=db('show server_version')
    check('official image private relations',db("select count(*) from pg_class where relnamespace='hi'::regnamespace and relkind in ('r','p') and relrowsecurity and relforcerowsecurity"),'60')
    for role in ['anon','authenticated','service_role']:
        check(role+' has no direct private privileges',db(f"select count(*) from pg_class where relnamespace='hi'::regnamespace and relkind in ('r','p') and has_table_privilege('{role}',oid,'SELECT,INSERT,UPDATE,DELETE')"),'0')
    email='local-'+uuid.uuid4().hex+'@example.invalid'
    password=secrets.token_urlsafe(24)
    user_id=None
    bucket='exit-'+uuid.uuid4().hex[:16]
    obj='/storage/v1/object/'+bucket+'/vanilla.wav'
    buf=io.BytesIO()
    with wave.open(buf,'wb') as wav:
        wav.setparams((1,2,8000,0,'NONE','not compressed'))
        wav.writeframes(b'\x00\x00\x10\x00'*400)
    raw=buf.getvalue()
    try:
        code,body=call('POST','/auth/v1/admin/users',service,body={'email':email,'password':password,'email_confirm':True})
        check('create isolated auth account',code,200)
        user_id=str(uuid.UUID(json.loads(body)['id']))
        code,body=call('POST','/auth/v1/token?grant_type=password',anon,body={'email':email,'password':password})
        check('sign in via real GoTrue',code,200)
        token=json.loads(body)['access_token']
        code,body=call('GET','/auth/v1/user',anon,token)
        check('GoTrue resolves exact synthetic user',code==200 and json.loads(body)['id']==user_id,True)
        code,_=call('POST','/storage/v1/bucket',service,body={'id':bucket,'name':bucket,'public':False})
        check('create a private bucket',code,200)
        check('save original through Storage API',call('POST',obj,service,body=raw,audio=True)[0],200)
        for label,key,jwt in [('guest',anon,None),('unassigned user',anon,token)]:
            status,body=call('GET',obj,key,jwt)
            check(label+' cannot download original',status in (400,401,403,404) and body!=raw,True)
        status,body=call('GET',obj,service)
        check('private source SHA256 on first read',hashlib.sha256(body).hexdigest(),hashlib.sha256(raw).hexdigest())
        assert status==200
        metadata=db("select version from storage.objects where bucket_id='"+bucket+"' and name='vanilla.wav'")
        check('assigned storage version exists',bool(metadata),True)
        with tempfile.TemporaryDirectory(dir=root) as work:
            backup=Path(work)/'object';backup.write_bytes(body)
            check('delete the isolated original',call('DELETE',obj,service)[0],200)
            check('deleted object is unavailable',call('GET',obj,service)[0] in (400,404),True)
            check('restore verified original to Storage API',call('POST',obj,service,body=backup.read_bytes(),audio=True)[0],200)
        restored=db("select version from storage.objects where bucket_id='"+bucket+"' and name='vanilla.wav'")
        check('reupload has a distinct storage version',bool(restored) and restored!=metadata,True)
        status,body=call('GET',obj,service)
        check('restored object byte-for-byte match',status==200 and body==raw,True)
        check('logout on isolated Auth',call('POST','/auth/v1/logout',anon,token)[0] in (200,204),True)
    finally:
        call('DELETE',obj,service)
        call('DELETE','/storage/v1/bucket/'+bucket,service)
        if user_id:call('DELETE','/auth/v1/admin/users/'+user_id,service)
    print('official stack checks:',len(result['checks']))


if __name__=='__main__':
    try:main()
    except subprocess.CalledProcessError as error:
        print('isolated command failed:',(error.stderr or '')[:500])
        raise SystemExit(1)
