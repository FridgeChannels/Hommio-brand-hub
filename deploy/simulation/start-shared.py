"""Start the path-scoped gateway on the existing host, using only public Supabase access + its own capability."""
import hashlib
import json
import os
import secrets
import subprocess
from pathlib import Path

root = Path(__file__).resolve().parent
version = root.name
port = int(os.environ.get('SIM_LOOPBACK_PORT','18504'))
runtime = 'hommio-klaviyo-general-api-20261221'
settings = json.loads(subprocess.check_output(['docker', 'inspect', runtime]))[0]['Config']
public_env = dict(v.split('=', 1) for v in settings['Env'] if v.startswith(('SUPABASE_URL=', 'SUPABASE_ANON_KEY=')))
secret = root.parent / 'gateway-key'
if not secret.exists():
    with os.fdopen(os.open(secret, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), 'w') as stream:
        stream.write(secrets.token_urlsafe(40))
gateway_key = secret.read_text().strip()
subprocess.run(['docker', 'run', '-d', '--name', 'hommio-simulation-shared-'+version, '--restart', 'unless-stopped',
    '--health-cmd', """node -e "fetch('http://127.0.0.1:8080/sim/entry.js').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))" """,
    '--memory', '192m', '--pids-limit', '80', '--read-only', '--cap-drop', 'ALL','--security-opt','no-new-privileges',
    '-p',f'127.0.0.1:{port}:8080','-v',f'{root}:/release:ro','-w','/release',
    '--add-host','tapnext.hommio.ai:host-gateway','-e','SUPABASE_URL','-e','SUPABASE_ANON_KEY','-e','SIM_GATEWAY_KEY','-e','SIM_WEB_ROOT=/release/web',
    settings['Image'],'node','/release/gateway/shared-gateway.mjs'],env={**os.environ,**public_env,'SIM_GATEWAY_KEY':gateway_key},check=True,stdout=subprocess.DEVNULL)
print('Gateway verification digest', hashlib.sha256(gateway_key.encode()).hexdigest())
