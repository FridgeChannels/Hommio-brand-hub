"""Mount only /sim/* on tapnext; preserve existing host routes and keep a rollback copy."""
import fcntl
import json
import os
from pathlib import Path
import shutil
import subprocess
import time
import urllib.request

def run(*args):
    return subprocess.check_output(args,stderr=subprocess.PIPE)
def active():
    return json.load(urllib.request.urlopen('http://127.0.0.1:2019/config/',timeout=4))
def adapt(path):
    return json.loads(run('caddy','adapt','--adapter','caddyfile','--config',str(path)))
path=Path('/etc/caddy/Caddyfile')
lock=open('/run/lock/hommio-pilot-release.lock','a')
fcntl.flock(lock,fcntl.LOCK_EX)
old=path.read_text()
assert active()==adapt(path)
hostname='tapnext.hommio.ai {'
start=old.index(hostname)
stop=old.index('\n}',start)
pos=old.index('\n\troute {',start,stop)+len('\n\troute {')
shared_route='\n\t\treverse_proxy /sim/* 127.0.0.1:18504'
if '/sim/*' in old[start:stop]:
    previous_route=shared_route.replace('18504','18503')
    assert previous_route in old[start:stop] or shared_route in old[start:stop]
    candidate=old[:start]+old[start:stop].replace(previous_route,shared_route)+old[stop:]
else:
    candidate=old[:pos]+shared_route+old[pos:]
legacy='sim.hommio.ai {\n\treverse_proxy 127.0.0.1:18486\n}'
redirected='sim.hommio.ai {\n\thandle /sim/report {\n\t\treverse_proxy 127.0.0.1:18486\n\t}\n\t@entry {\n\t\tmethod GET HEAD\n\t\tpath /sim/p/*\n\t}\n\thandle @entry {\n\t\tredir https://tapnext.hommio.ai{uri} 302\n\t}\n\thandle {\n\t\trespond "Simulation moved to tapnext.hommio.ai/sim/p/{SN}" 410\n\t}\n}'
if legacy in candidate:
    candidate=candidate.replace(legacy,redirected,1)
elif 'sim.hommio.ai {' in candidate:
    assert redirected in candidate
assert run('curl','-s','-o','/dev/null','-w','%{http_code}','http://127.0.0.1:18504/sim/p/UNKNOWN-SN')==b'403'
if old==candidate:
    print('Simulation routes already active')
    raise SystemExit(0)
suffix=str(time.time_ns())
nextfile=path.with_name('Caddyfile.shared-sim-'+suffix)
backup=path.with_name('Caddyfile.before-shared-sim-'+suffix)
nextfile.write_text(candidate)
run('caddy','validate','--adapter','caddyfile','--config',str(nextfile))
assert path.read_text()==old and active()==adapt(path)
shutil.copy2(path,backup)
os.replace(nextfile,path)
try:
    run('caddy','reload','--adapter','caddyfile','--config',str(path))
    status=run('curl','--resolve','tapnext.hommio.ai:443:127.0.0.1','-s','-o','/dev/null','-w','%{http_code}','https://tapnext.hommio.ai/sim/p/UNKNOWN-SN')
    assert status==b'403'
except BaseException:
    shutil.copy2(backup,path)
    run('caddy','reload','--adapter','caddyfile','--config',str(path))
    raise
print('tapnext /sim/* routed; rollback copy:',backup)
