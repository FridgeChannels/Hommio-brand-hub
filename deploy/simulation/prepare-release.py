"""Prepare an isolated runtime bundle from a schema-only pg_dump and a consumer dist."""
import argparse
import shutil
from pathlib import Path

parser = argparse.ArgumentParser()
parser.add_argument('schema', type=Path)
parser.add_argument('dist', type=Path)
parser.add_argument('output', type=Path)
args = parser.parse_args()
here = Path(__file__).resolve().parent
repo = here.parents[1]
out = args.output
out.mkdir(parents=True, exist_ok=False)
schema = args.schema.read_text()
if 'CREATE TABLE public.hommio_card (' not in schema or '\nCOPY ' in schema or '\nINSERT INTO ' in schema:
    raise ValueError('Expected a schema-only output from the local test database')
shutil.copytree(args.dist, out / 'web')
index = out / 'web/index.html'
index.write_text(index.read_text().replace('<head>', '<head><script src="/sim/browser.js"></script>', 1))
(out / 'gateway').mkdir()
for name in ('gateway.mjs', 'time.mjs', 'entry.js', 'browser.js', 'entry.html'):
    shutil.copy2(here/name, out/'gateway'/name)
for name in ('nginx.conf', 'compose.yaml','setup-db.sql'):
    shutil.copy2(here/name, out/name)
schema = schema.replace('CREATE SCHEMA public;', 'CREATE SCHEMA IF NOT EXISTS public;')
prefix = """\\set ON_ERROR_STOP on
do $$ begin if current_database()<>'hommio_simulation' then raise exception 'Simulation only'; end if; end $$;
create schema extensions;
create extension pgcrypto with schema extensions;
create extension "uuid-ossp" with schema extensions;
create extension vector with schema public;
create schema auth;
create table auth.users(id uuid primary key);
"""
scripts = [repo/'supabase/intelligence/first-store/action-permission.sql',
           repo/'supabase/intelligence/p0a-v1/observations.sql', here/'store.sql', here/'seed.sql']
grants = """
grant usage on schema public, extensions to service_role;
grant select, insert, update, delete on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;
"""
(out/'install.sql').write_text(prefix + schema + '\nset search_path=public,extensions;\n'
    + '\n'.join(p.read_text() for p in scripts) + grants)
