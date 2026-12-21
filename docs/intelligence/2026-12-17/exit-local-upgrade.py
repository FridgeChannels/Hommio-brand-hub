"""Build a pre-hi household, install, restore, then run identical local app requests against each."""
import importlib.util
import json
import re
import subprocess
import sys
import tempfile
import uuid
from pathlib import Path

here=Path(__file__).resolve().parent
spec=importlib.util.spec_from_file_location("lab",here/"local-list-setup.py")
lab=importlib.util.module_from_spec(spec)
spec.loader.exec_module(lab)
parity = '--production-parity' in sys.argv
prefix = 'parity-' if parity else ''
seed=(lab.root/('exit-production-parity-db' if parity else 'exit-enriched-db' if '--enriched' in sys.argv else 'exit-run-db')).read_text().strip()
assert re.fullmatch(r'h02t_exit_[0-9a-f]{10}',seed)
lab.require_local(seed)


def fresh(template):
    db='h02t_exit_'+uuid.uuid4().hex[:10]
    lab.query(seed,'create database '+db+' template '+template)
    lab.require_local(db)
    return db


def run():
    before=fresh(seed)
    # This database was just created from an isolated synthetic household and is never used by an app.
    lab.query(before,"""begin;alter table public.hommio_product drop constraint hi_product_store_scope;
       drop schema hi cascade;drop index if exists public.hi_event_owner, public.hi_campaign_owner,public.hi_product_owner;
       alter table public.hommio_product drop column source_scope_id,drop column source_scope_kind;commit;""")
    assert lab.query(before,"select to_regnamespace('hi') is null")=='t'
    after=fresh(before)
    for name in ('candidate-public-keys.sql','candidate-foundation.sql','candidate-profile-membership.sql','candidate-delivery.sql','candidate-product-scope-post.sql'):
        lab.query(after,(here/name).read_text())
    lab.query(after,subprocess.check_output([sys.executable,str(here/'render-fact-partitions.py'),'2026-12'],text=True))
    assert lab.query(after,"select count(*) from pg_class where relnamespace='hi'::regnamespace and relkind in ('r','p')")=='60'
    restored=fresh('template0')
    with tempfile.TemporaryDirectory(dir=lab.root) as tmp:
        backup=Path(tmp)/'snapshot.dump'
        for tool,options in [('pg_dump',['-d',after,'-Fc','-f',str(backup)]),('pg_restore',['-d',restored,'--exit-on-error',str(backup)])]:
            subprocess.run([str(lab.bin_dir/tool),*lab.conn,*options],check=True,env=lab.env)
    observations={}
    for name,db in [('before',before),('installed',after),('restored',restored)]:
        (lab.root/('exit-'+prefix+name+'-db')).write_text(db)
        process=subprocess.run([sys.executable,str(here/'exit-local-http.py'),prefix+name],capture_output=True,text=True)
        snapshot=json.loads((here/('exit-local-http-'+prefix+name+'.json')).read_text())
        observations[name]={'db':db,'appDb':snapshot['db'],'exit':process.returncode,'failures':snapshot['failures']}
    # Compare actual business output, excluding test-run IDs, start times and elapsed time.
    def stable(name):
        rows=json.loads((here/('exit-local-http-'+prefix+name+'.json')).read_text())['checks']
        return {r['label']:(r.get('value',{}).get('field') if r['label'].startswith('Brand · cold') else r.get('value'))
                for r in rows if r['passed'] and 'browser paint' not in r['label'] and 'tab switch' not in r['label']}
    compare={k:stable('before')[k]==stable('installed')[k]==stable('restored')[k] for k in stable('before')}
    report={'source':seed,'variants':observations,'businessOutputMatches':compare}
    (here/('exit-local-upgrade-'+prefix+'result.json')).write_text(json.dumps(report,indent=2)+'\n')
    print(json.dumps(observations),compare)
    assert all(v['exit']==0 for v in observations.values()) and all(compare.values())


if __name__=='__main__':run()
