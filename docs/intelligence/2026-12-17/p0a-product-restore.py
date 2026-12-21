"""Stream a eight-table local catalog archive into an empty local DB; do not export row data."""
import json
import re
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path
from uuid import uuid4

here = Path(__file__).resolve().parent
prefix = ['docker','--host','unix:///Users/markbai/.colima/h02t/docker.sock','exec']
src = 'postgres'
dst = 'p0a_catalog_' + uuid4().hex[:12]
assert re.fullmatch(r'p0a_catalog_[0-9a-f]{12}',dst)
tables = ['public.hommio_product','hi.scope','hi.market_route','hi.concept','hi.object','hi.object_revision','hi.variant','hi.offer']


def execute(args, payload=b''):
    r = subprocess.run(prefix + (['-i'] if payload else []) + ['supabase_db_h02t-handson'] + args, input=payload,capture_output=True,timeout=60)
    if r.returncode:
        raise RuntimeError(r.stderr.decode()[:1200])
    return r


def sql(db, query):
    return execute(['psql','-U','supabase_admin','-d',db,'-XqAt','-v','ON_ERROR_STOP=1','-c',query])


def value(db,q):
    return sql(db,q).stdout.decode().strip()


def signature(db,t):
    return json.loads(value(db,f"select jsonb_build_array(count(*),md5(coalesce(string_agg(v,'' order by v),''))) from (select md5(to_jsonb(t)::text) v from {t} t) s"))


result = {'at':datetime.now(timezone.utc).isoformat(),'tables':{},'checks':{}}
archive = execute(['pg_dump','-U','supabase_admin','-d',src,'-Fc']+[arg for t in tables for arg in ('-t',t)]).stdout
sql(src,'create database '+dst+' template template0')
try:
    sql(src,'revoke connect on database '+dst+' from public')
    sql(dst,'''create schema hi;create schema extensions;create extension pgcrypto with schema extensions;
    create table public.customer(id bigint primary key);

    create table public.customer_shopify_config(customer_id bigint,shop_domain text,status text);''')
    sql(dst,value(src,"select pg_get_functiondef('public.set_reorder_updated_at()'::regprocedure)"))
    account_schema=execute(['pg_dump','-U','supabase_admin','-d',src,'-Fc','--schema-only','-t','public.reorder_selling_account']).stdout
    execute(['pg_restore','--exit-on-error','-U','supabase_admin','-d',dst],account_schema)
    # Only the referenced identification columns from parents outside the archive.
    for statement in [
        "select format('insert into public.customer values (%L);',customer_id) from (select customer_id from hi.scope union select customer_id from public.hommio_product) s",
        "select format('insert into public.reorder_selling_account select * from jsonb_populate_record(null::public.reorder_selling_account,%L);',to_jsonb(a)) from public.reorder_selling_account a where exists(select from public.hommio_product p where p.amazon_selling_account_id=a.id and p.customer_id=a.customer_id)",
        "select format('insert into public.customer_shopify_config values (%L,%L,%L);',customer_id,shop_domain,status) from public.customer_shopify_config where customer_id=9017",
    ]:
        sql(dst,value(src,statement))
    triggers = value(src,"select string_agg(pg_get_functiondef(p.oid),E';\n')||';' from pg_proc p where p.oid in (select tgfoid from pg_trigger where not tgisinternal and tgrelid in ('hi.object'::regclass,'hi.variant'::regclass,'public.hommio_product'::regclass))")
    sql(dst,triggers)
    execute(['pg_restore','--exit-on-error','-U','supabase_admin','-d',dst],archive)
    for t in tables:
        left,right = signature(src,t),signature(dst,t)
        assert left == right,t
        result['tables'][t]={'rows':right[0],'equal':True}
    sql(dst,(here/'p0a-product-object.sql').read_text())
    sql(dst,(here/'p0a-active-catalog.sql').read_text())
    sql(dst,(here/'p0a-variant-source.sql').read_text())
    for file in ['p0a-variant-source-check.sql','p0a-active-catalog-check.sql','p0a-product-object-check.sql','p0a-product-delete-check.sql','p0a-variant-lifetime-check.sql','p0a-product-store-rehearsal.sql']:
        result['checks'][file] = sql(dst,(here/file).read_text()).stderr.decode().strip()
    if '--shopify-stores' in sys.argv:
        sql(dst,'alter table public.customer_shopify_config add column updated_at timestamptz')
        extra=['public.hommio_shopify_catalog_sync','public.hommio_product_list','public.hommio_product_list_item','public.hommio_dtc_featured_candidates']
        schemas=execute(['pg_dump','-U','supabase_admin','-d',src,'-Fc','--schema-only']+[arg for t in extra for arg in ('-t',t)]).stdout
        execute(['pg_restore','--exit-on-error','-U','supabase_admin','-d',dst],schemas)
        names=['hommio_read_dtc_featured','hommio_publish_products','hommio_save_dtc_featured_rule','hommio_refresh_dtc_featured_catalog','hommio_apply_shopify_catalog_rows','hommio_apply_shopify_catalog_sync']
        for name in names:
            sql(dst,value(src,"select pg_get_functiondef(oid) from pg_proc where proname='"+name+"'"))
        sql(dst,value(src,"select pg_get_functiondef('public.hommio_archive_previous_shopify_catalog()'::regprocedure)"))
        sql(dst,value(src,"select pg_get_triggerdef(oid) from pg_trigger where tgfoid='public.hommio_archive_previous_shopify_catalog()'::regprocedure"))
        if '--candidate' in sys.argv:
            sql(dst,(here/'candidate-shopify-catalog-stores.sql').read_text())
        result['checks']['daily-sync-stores']=sql(dst,(here/'p0a-shopify-stores-check.sql').read_text()).stderr.decode().strip()
        if '--manual-import' in sys.argv:
            sql(dst,(here/'candidate-shopify-manual-import.sql').read_text())
            result['checks']['manual-import']=sql(dst,(here/'p0a-shopify-manual-check.sql').read_text()).stderr.decode().strip()
        if '--amazon' in sys.argv:
            table=execute(['pg_dump','-U','supabase_admin','-d',src,'-Fc','--schema-only','-t','public.hommio_amazon_catalog_sync']).stdout
            execute(['pg_restore','--exit-on-error','-U','supabase_admin','-d',dst],table)
            sql(dst,value(src,"select pg_get_functiondef(oid) from pg_proc where proname='hommio_save_amazon_catalog'"))
            if '--amazon-candidate' in sys.argv:
                sql(dst,(here/'candidate-amazon-catalog-stores.sql').read_text())
            result['checks']['amazon']=sql(dst,(here/'p0a-amazon-stores-check.sql').read_text()).stderr.decode().strip()
        if '--card-commerce' in sys.argv:
            sql(dst,'''alter table public.customer add column nickname text;
              create table public.hommio_card(customer_id bigint,sn text,box_id uuid,primary key(customer_id,sn));
              create table public.hommio_box(id uuid,customer_id bigint,order_id bigint);
              create table public.hommio_order_channel(order_id bigint,customer_id bigint,channel text);
              create table public.magnet(customer_id bigint,sn text);''')
            sql(dst,value(src,"select pg_get_functiondef('public.hommio_card_context(text)'::regprocedure)"))
            sql(dst,"set check_function_bodies=off;"+value(src,"select string_agg(pg_get_functiondef(p.oid),E';\n') from pg_proc p where p.oid in (select tgfoid from pg_trigger where tgrelid='public.hommio_event'::regclass and not tgisinternal)"))
            extra=execute(['pg_dump','-U','supabase_admin','-d',src,'-Fc','--schema-only','-t','hi.route','-t','public.hommio_event']).stdout
            execute(['pg_restore','--exit-on-error','-U','supabase_admin','-d',dst],extra)
            sql(dst,(here/'candidate-card-commerce-store.sql').read_text())
            result['checks']['card-commerce']=sql(dst,(here/'p0a-card-commerce-store-check.sql').read_text()).stderr.decode().strip()
        if '--edit' in sys.argv:
            sql(dst,(here/'candidate-shopify-catalog-edit.sql').read_text())
            result['checks']['edit']=sql(dst,(here/'p0a-shopify-edit-check.sql').read_text()).stderr.decode().strip()
    report='p0a-shopify-stores-result.json' if '--shopify-stores' in sys.argv else 'p0a-product-restore-result.json'
    if '--manual-import' in sys.argv:
        report='p0a-shopify-manual-result.json'
    if '--edit' in sys.argv:
        report='p0a-shopify-edit-result.json'
    if '--amazon' in sys.argv:
        report='p0a-amazon-stores-result.json'
    if '--card-commerce' in sys.argv:
        report='p0a-card-commerce-store-result.json'
    (here/report).write_text(json.dumps(result,indent=2)+'\n')
    print(json.dumps(result['checks']))
finally:
    sql(src,'drop database '+dst)
