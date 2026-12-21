"""Launch a fresh native test DB, private PostgREST, and two isolated local browser sessions."""
import base64
import hashlib
import hmac
import importlib.util
import json
import os
import secrets
import socket
import subprocess
import sys
import tempfile
import time
import uuid
from pathlib import Path
from urllib.parse import urlencode

here = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("setup", here/"local-list-setup.py")
setup = importlib.util.module_from_spec(spec)
spec.loader.exec_module(setup)
root = setup.root
variant = sys.argv[1] if len(sys.argv)>1 else 'current'
assert variant in ('current','before','installed','restored','enriched','parity-before','parity-installed','parity-restored')
source = (root/("exit-run-db" if variant=='current' else "exit-"+variant+"-db")).read_text().strip()
assert setup.re.fullmatch(r'h02t_exit_[0-9a-f]{10}',source)
setup.require_local(source)
db = 'h02t_exit_' + uuid.uuid4().hex[:10]
setup.query(source,'create database '+db+' template '+source)
setup.require_local(db)
with tempfile.TemporaryDirectory(prefix="h02t-list-",dir=root) as temp:
    run = Path(temp)
    rest = run/'rest.sock'
    secret = secrets.token_urlsafe(48)
    def encode(raw):
        return base64.urlsafe_b64encode(raw).decode().rstrip('=')
    def token(role):
        payload = encode(json.dumps({'role':role, 'exp':int(time.time())+900}).encode())
        body = encode(b'{"alg":"HS256","typ":"JWT"}')+'.'+payload
        return body+'.'+encode(hmac.new(secret.encode(),body.encode(),hashlib.sha256).digest())
    conf=run/'rest.conf'
    conf.write_text('db-uri = "postgresql://authenticator@/'+db+'?'+urlencode({'host':str(root/'socket'),'port':55471})+'"\n'
                    'db-schemas = "public"\ndb-config = false\ndb-anon-role = "anon"\n'
                    'server-unix-socket = "'+str(rest)+'"\nserver-unix-socket-mode = "600"\njwt-secret = "'+secret+'"\n')
    conf.chmod(0o600)
    with (run/'rest.log').open('wb') as log:
        api=subprocess.Popen([str(setup.bin_dir/'postgrest'),str(conf)],env=setup.env,stdout=log,stderr=log)
        try:
            for _ in range(50):
                if api.poll() is not None:
                    raise RuntimeError("Local PostgREST startup failed")
                if rest.exists():
                    break
                time.sleep(.1)
            env={k:os.environ[k] for k in ('PATH','HOME','TMPDIR') if k in os.environ}
            env.update(HOMMIO_ENV_FILE='/dev/null',H02T_VARIANT=variant,H02T_ROOT=str(root),H02T_DB=db,H02T_REST=str(rest),
                       SUPABASE_URL='http://h02t.localhost',SUPABASE_ANON_KEY=token('anon'),SUPABASE_SERVICE_ROLE_KEY=token('service_role'),
                       NODE_ENV='test', SECRETS_PROVIDER='env',HOMMIO_CONSUMER_ORIGIN='https://household.test')
            result=subprocess.run(['node','--import','tsx',str(here/'exit-local-http.mjs')],env=env,timeout=180)
        finally:
            api.terminate()
            try: api.wait(timeout=3)
            except subprocess.TimeoutExpired: api.kill();api.wait()
        sys.exit(result.returncode)
