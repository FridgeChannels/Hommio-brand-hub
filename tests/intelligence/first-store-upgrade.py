"""Run exclusively on a new database copied from the pre-Intelligence local rehearsal."""
import importlib.util
import subprocess
import tempfile
import uuid
from pathlib import Path

repo = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location("lab", repo / "docs/intelligence/2026-12-17/local-list-setup.py")
lab = importlib.util.module_from_spec(spec)
spec.loader.exec_module(lab)
seed = (lab.root / "exit-parity-before-db").read_text().strip()
lab.require_local(seed)
assert lab.query(seed, "select to_regnamespace('hi') is null") == 't'
db = 'h02t_release_' + uuid.uuid4().hex[:12]
lab.query(seed, 'create database ' + db + ' template ' + seed)
lab.require_local(db)
def install(script, ok=True):
    args = [str(lab.bin_dir/'psql'), '-Xq', '-v', 'ON_ERROR_STOP=1', *lab.conn, '-d', db,
            '-f', str(repo/'supabase/intelligence/first-store'/script)]
    result = subprocess.run(args, capture_output=True, text=True, env=lab.env)
    if (result.returncode == 0) != ok:
        raise RuntimeError(result.stderr or 'Expected installation to fail')
    return result.stderr
try:
    # Exercise both same columns under a different name and a conflicting canonical name.
    lab.query(db, 'create index hi_product_owner on public.hommio_product(id)')
    assert 'hi_product_owner' in install('prepare-keys.psql', False)
    assert lab.query(db, "select not exists(select from pg_attribute where attrelid='public.hommio_product'::regclass and attname='source_scope_id' and not attisdropped)") == 't'
    lab.query(db, 'drop index public.hi_product_owner')
    # Compare the same original business entry point on both sides of installation.
    legacy = """select md5(string_agg(to_jsonb(x)::text,'|' order by c.sn))
        from public.hommio_card c cross join lateral public.hommio_card_context(c.sn) x"""
    before_context = lab.query(db, legacy)
    assert before_context
    before = lab.query(db, 'select count(*) from public.hommio_event')
    install('prepare-keys.psql')
    def keys():
        return lab.query(db, "select array_agg(indexrelid order by indexrelid) from pg_index where indrelid in ('public.hommio_event'::regclass,'public.hommio_campaign'::regclass,'public.hommio_product'::regclass)")
    previous = keys()
    install('prepare-keys.psql')
    assert previous == keys()
    assert before == lab.query(db, 'select count(*) from public.hommio_event')
    def foundation():
        package = subprocess.check_output(['python3', str(repo/'supabase/intelligence/first-store/render-foundation.py')], text=True)
        return lab.sql(db, package)
    first = foundation()
    assert first.returncode == 0, first.stderr
    assert lab.query(db, "select count(*) from pg_inherits where inhparent='hi.fact'::regclass") == '2'
    assert lab.query(db, "select count(*) from pg_class where relnamespace='hi'::regnamespace and relkind in ('r','p') and not relrowsecurity") == '0'
    assert lab.query(db, "select not has_schema_privilege('authenticated','hi','usage')") == 't'
    second = foundation()
    assert second.returncode != 0, 'An existing schema requires version reconciliation'
    assert before == lab.query(db, 'select count(*) from public.hommio_event')
    install('product-ownership.psql')
    assert lab.query(db, """select convalidated from pg_constraint where conrelid='public.hommio_product'::regclass
        and conname='hi_product_store_scope'""") == 't', 'Missing store-only product foreign key'
    install('capture.psql')
    install('profiles.psql')
    install('groups.psql')
    install('maintenance.sql')
    # Simulate the end of the precreated horizon by removing one empty future partition here only.
    upcoming = lab.query(db, "select 'fact_'||to_char(date_trunc('month',statement_timestamp() at time zone 'UTC')+interval '1 month','YYYYMM')")
    lab.query(db, f'drop table hi.{upcoming}')
    assert lab.query(db, 'select hi.ensure_first_store_partitions()') == '1'
    assert lab.query(db, 'select hi.ensure_first_store_partitions()') == '0'
    install('quikr.sql')
    install('audio-turn.sql')
    assert lab.query(db, legacy) == before_context
    check = (repo/'tests/intelligence/first-store-capture.sql').read_text()
    lab.query(db, check)
    restored = 'h02t_release_' + uuid.uuid4().hex[:12]
    lab.query(seed, 'create database '+restored+' template template0')
    try:
        with tempfile.TemporaryDirectory(dir=lab.root) as tmp:
            dump = str(Path(tmp)/'release.dump')
            for tool, args in [('pg_dump',['-d',db,'-Fc','-f',dump]),
                               ('pg_restore',['-d',restored,'--exit-on-error',dump])]:
                subprocess.run([str(lab.bin_dir/tool),*lab.conn,*args],check=True,env=lab.env)
        for query in [legacy, 'select count(*) from hi.fact', 'select count(*) from hi.interpretation',
                      'select count(*) from hi.card_group_version']:
            assert lab.query(db, query) == lab.query(restored, query)
        assert lab.query(restored,'select count(*) from hi.interpretation') == '1'
        print('PASS: SQL dump restored into a new local database; legacy card context, actions, intent and group counts match.')
    finally:
        lab.query(seed, 'drop database '+restored)
    print('PASS: missing future partition recreated once; brand readback of authorized current intent; separate observation and list purposes.')
    print('PASS: disabled default, eligible shop and card, live receipt, duplicate receipt, wrong shop and disabled store.')
    print('PASS: atomic foundation, member tables and two UTC partitions installed; private relations use RLS, public role lacks schema access, repeat refused.')
    print('PASS: conflicting name refused before changing product, keys installed, replay retained index OIDs and event count.')
finally:
    # db is allocated above exclusively for this test.
    lab.query(seed, 'drop database ' + db)
