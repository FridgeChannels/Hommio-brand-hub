"""Probe the dedicated H02-T database through a Unix-only PostgREST process."""
import base64
import hashlib
import hmac
import http.client
import json
import os
import re
import secrets
import socket
import subprocess
import time
from pathlib import Path
from urllib.parse import urlencode

HERE=Path(__file__).resolve().parent
failure_file=HERE/"local-rest-result.json"
if failure_file.exists() and json.loads(failure_file.read_text()).get("full_suite")=="failed":
    raise SystemExit("H02-T REST remains failed. See local-rest-result.json before running further API tests.")
result=json.loads((HERE/"local-drill-result.json").read_text())
root=Path(result["runtime"]).resolve()
db=result["database"]
assert root.parent==Path("/private/tmp") and root.name.startswith("hommio-hi-pg17.") and root.stat().st_uid==os.getuid()
assert re.fullmatch(r"h02t_stock_[a-f0-9]{10}",db)
sock=root/"socket"
api=sock/"api.sock"
psql=[str(root/"binroot/bin/psql"),"-XqAt","-h",str(sock),"-p","55471","-d",db,"-U","supabase_admin","-c"]
assert subprocess.check_output(psql+["show data_directory"],text=True).strip()==str(root/"data")
assert subprocess.check_output([str(root/"binroot/bin/postgrest"),"--version"],text=True).strip()=="PostgREST 14.5"
config=root/"rest.conf"
if not config.exists():
    secret=secrets.token_urlsafe(48)
    with os.fdopen(os.open(config,os.O_WRONLY|os.O_CREAT|os.O_EXCL,0o600),"w") as f:
        f.write(f'db-uri = "postgresql://authenticator@/{db}?{urlencode({"host":str(sock),"port":"55471"})}"\n')
        f.write(f'db-schemas = "public"\ndb-anon-role = "anon"\njwt-secret = "{secret}"\n')
        f.write(f'server-unix-socket = "{api}"\nserver-unix-socket-mode = "600"\ndb-config = false\n')
else:
    stored=config.read_text()
    assert re.search(rf'postgresql://authenticator@/{db}\?',stored)
    secret=re.search(r'jwt-secret = "([^"]+)"',stored)[1]

def enc(data):
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode()


def token(role):
    header=enc(b'{"alg":"HS256","typ":"JWT"}')
    payload=enc(json.dumps({"role":role,"exp":int(time.time())+120}).encode())
    body=header+"."+payload
    return body+"."+enc(hmac.new(secret.encode(),body.encode(),hashlib.sha256).digest())


def request(method,path,role=None,data=None,extra=None):
    s=socket.socket(socket.AF_UNIX);s.settimeout(4);s.connect(str(api))
    client=http.client.HTTPConnection("localhost",timeout=4)
    client.sock=s
    try:
        headers={"Accept":"application/json"}
        if role: headers["Authorization"]="Bearer "+token(role)
        if data is not None: headers["Content-Type"]="application/json"
        headers.update(extra or {})
        client.request(method,path,body=None if data is None else json.dumps(data),headers=headers)
        r=client.getresponse()
        raw=r.read()
        return r.status,json.loads(raw) if raw else None
    finally:
        client.close()


if not api.exists():
    with (root/"rest.log").open("ab") as out:
        process=subprocess.Popen([str(root/"binroot/bin/postgrest"),str(config)],env={"PATH":"/usr/bin:/bin","LC_ALL":"C"},stdin=subprocess.DEVNULL,stdout=out,stderr=out,start_new_session=True)
    for _ in range(60):
        if process.poll() is not None: raise RuntimeError("PostgREST stopped; inspect private rest.log")
        if api.exists():
            try:
                if request("GET","/hommio_list_item?select=id&limit=1")[0] != 503: break
            except OSError: pass
        time.sleep(0.15)
records=[]
def verify(name,status,condition):
    assert condition,(name,status)
    records.append({"name":name,"http":status})
for role in (None,"authenticated"):
    status,body=request("GET","/hommio_list_item?select=id&limit=1",role)
    verify("deny legacy table read: "+str(role),status,status in (401,403) and body["code"]=="42501")
status,body=request("GET","/hommio_list_item?select=id,purchased,revision","service_role")
verify("authorized scoped fixture visible",status,status==200 and len(body)==1 and body[0]["purchased"] and body[0]["revision"]==2)
status,body=request("GET","/scope","service_role",extra={"Accept-Profile":"hi"})
verify("hi schema not exposed",status,status==406 and body["code"]=="PGRST106")
args=json.loads(subprocess.check_output(psql+["select json_build_object('p_customer',customer_id,'p_sn',sn,'p_operation',operation_id,'p_id',request->0,'p_action',request->1,'p_label',request->2,'p_purchased',request->3,'p_revision',request->4) from public.hommio_list_operation where request->>1='add' limit 1"],text=True))
status,body=request("POST","/rpc/hommio_edit_list","service_role",args)
verify("replay old list RPC using legacy arguments",status,200<=status<300)
# Permanent business conflicts require a bounded reply before the API phase can pass.
# Retain the recorded failed check until the compatibility fix is approved and independently validated.
assert subprocess.check_output(psql+["select count(*) from public.hommio_list_operation"],text=True).strip()=="2"
print("Positive-path observations only:",records)
raise SystemExit("HTTP conflict acceptance is pending; no full-suite pass")
