"""Phase 0 isolated PostgreSQL checks, invoked only on the dedicated native cluster."""
import hashlib
import importlib.util
import json
import os
import re
import subprocess
import sys
import uuid
from datetime import datetime, timezone
from pathlib import Path

here = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("local_setup", here/"local-list-setup.py")
lab = importlib.util.module_from_spec(spec)
spec.loader.exec_module(lab)
root = lab.root
dbfile = root/"exit-run-db"
report = here/"exit-local-db-result.json"
template = (root/"shared-list-test-v2-db").read_text().strip()
assert re.fullmatch(r"h02t_share_[0-9a-f]{10}", template)

def record(name, actual, expected):
    result["checks"][name]={"actual":actual,"expected":expected,"pass":actual==expected}
    report.write_text(json.dumps(result,ensure_ascii=False,indent=2)+"\n")
    if actual!=expected:
        raise ValueError((name,actual,expected))

def uid(label):
    return str(uuid.uuid5(uuid.NAMESPACE_URL,"https://h02t.invalid/"+label))

def prepare():
    catalog={x['n']:x for x in map(json.loads,(here.parent/'2026-12-16/catalog.jsonl').read_text().splitlines())}
    funcs={}
    views={}
    pattern=re.compile(r"^create (?:or replace )?function public\.(\w+)\s*\([^;]*?\bas\s+\$\$(.*?)\$\$\s*;|^alter function public\.(\w+)\s*\([^;]*?\)\s+rename to (\w+)\s*;",re.M|re.I|re.S)
    for p in sorted((lab.repo/"supabase/migrations").glob("*.sql")):
        for vm in re.finditer(r"^create (?:or replace )?view public\.(\w+)[^;]+;",p.read_text(),re.M|re.I|re.S):
            views[vm[1]]=vm[0]
        for m in pattern.finditer(p.read_text()):
            if m[1]: funcs[m[1]]=m[0]
            elif m[3] in funcs:
                funcs[m[4]]=re.sub(r"(function public\.)"+m[3]+r"\b",r"\g<1>"+m[4],funcs[m[3]],count=1,flags=re.I)
    want=set()
    def need(n):
        if n in want:return
        want.add(n)
        for dep in re.findall(r"public\.(\w+)\s*\(",funcs[n]):
            if dep in funcs and dep!=n:need(dep)
    for name in """hommio_quikr_guide hommio_card_target_context hommio_claim_card_coupon hommio_disconnect_card_session hommio_capture_klaviyo_card_binding hommio_card_community_read hommio_set_community_save hommio_card_community hommio_card_quikr_menu hommio_card_quikr_links hommio_card_wallet_read hommio_card_home_read hommio_card_earn_actions hommio_shopping_recommendations hommio_card_home_with_hero hommio_submit_earn_survey hommio_earn_surveys hommio_card_coupon_offers""".split():
        if name in funcs:need(name)
    tables=set(['hommio_device_oauth','hommio_device_session','hommio_community_post','hommio_quikr_link'])
    tables.update(n for f in want for n in re.findall(r"public\.(\w+)",funcs[f]) if n in catalog)
    tables.update(['hommio_brand_setting','hommio_community_setting','hommio_action_report','hommio_attribution_report'])
    required_views = tables & views.keys()
    for n in required_views:
        tables.update(k for k in re.findall(r"public\.(\w+)", views[n]) if k in catalog)
    existing=set(q("select tablename from pg_tables where schemaname='public'").splitlines())
    statements=['set local check_function_bodies=false']
    for n in sorted(tables-existing):
        x=catalog[n]
        if x['k']!='r':continue
        fields=[re.sub(' IDENTITY ([ad])',lambda m:" generated "+("always" if m[1]=='a' else "by default")+" as identity",s) for s in x['cols']]
        fields=['"'+f.split(' ',1)[0]+'" '+f.split(' ',1)[1] for f in fields]
        for seq in {k for f in fields for k in re.findall(r"nextval\('(\w+)'::regclass",f)}:
            statements.append("create sequence if not exists public."+seq)
        fields+=['constraint '+key for key in x['constraints'] if ' PRIMARY KEY ' in key or ' UNIQUE ' in key]
        statements.append("create table public."+n+"("+",".join(fields)+")")
        if x['r']:statements.append("alter table public."+n+" enable row level security")
    for n in sorted(required_views):
        if n in existing:
            assert q("select count(*) from public."+n) == '0'
            statements.append("alter table public."+n+" rename to exit_fixture_empty_"+n)
        statements.extend([views[n],f"grant select on public.{n} to service_role"])
    existing_funcs=set(q("select proname from pg_proc where pronamespace='public'::regnamespace").splitlines())
    for n in sorted(want-existing_funcs):
        statements+=[funcs[n],f'revoke all on function public.{n} from public,anon,authenticated',f'grant execute on function public.{n} to service_role']
    for n in sorted(tables):
        if catalog[n]['k']=='r':
            actual=next((s.split(':')[1] for s in catalog[n]['grants'] if s.startswith('service_role:')),'')
            permissions=[v for v in actual.split(',') if v in ('SELECT','UPDATE','INSERT','DELETE')]
            if permissions:statements.append('grant '+','.join(permissions)+' on public.'+n+' to service_role')
    statements+=["insert into customer_shopify_config(customer_id,shop_domain,access_token_ref,status,shopify_customer_account_client_id) values(1,'h02t-a.myshopify.com','fixture','active','test-client')",
                 "insert into hommio_brand_setting(customer_id,brand_name) values(1,'Local Kitchen') on conflict(customer_id) do update set brand_name=excluded.brand_name"]
    statements+=['''
      insert into hommio_community_setting(customer_id,channel,enabled) values(1,'dtc',true);
      insert into hommio_community_post(id,customer_id,channel,origin,author,title,body,source,source_url,posted_at,product_id,topics)
      select '00000000-0000-4000-8000-000000000771',1,'dtc','imported','Local tester','Vanilla notes','Local vanilla recipe review','instagram','https://www.instagram.com/p/localfixture/',now(),id,array['Recipes'] from hommio_product where customer_id=1 limit 1;
      insert into hommio_quikr_link(customer_id,channel,purpose,title,url,shortcut,keywords) values (1,'dtc','link','Local FAQ','https://h02t-a.myshopify.com/pages/faq','support',array['help']);
      insert into hommio_point_ledger(customer_id,sn,action_key,points) values(1,'SHARED-LOCAL','open_card',17);
      update hommio_product set url='https://h02t-a.myshopify.com/products/vanilla',handle='vanilla',status='active',price='12.50' where customer_id=1;
      insert into hommio_channel_content(customer_id,channel,storefront_origin,storefront_shop_domain) values(1,'dtc','https://h02t-a.myshopify.com','h02t-a.myshopify.com');
    ''']
    q("begin;"+';\n'.join(statements)+";commit;")
    result['regressionDependencies']={'repositoryFunctionsInstalled':len(want-existing_funcs),'sourceTablesReferenced':len(tables),'projection':'New supporting tables retain audited columns, primary/unique keys and scoped service DML; broader production policies/triggers are not assumed.'}
    record("seeded old registered card context",q("select brand||'|'||channel from hommio_card_context('SHARED-LOCAL')"),"Local Kitchen|dtc")

def identities():
    s1,s2,p1,p2,p3,session,parallel,c1,c2=[uid(n) for n in ('one','two','ana','ben','other','session1','session2','conn1','conn2')]
    q(f"""begin;
    insert into hi.scope(customer_id,channel,scope_id,provider,account_ref,store_ref,scope_kind,state)
    values (1,'dtc','{s1}','shopify','act-1','store-one','store','active'),(1,'dtc','{s2}','shopify','act-2','store-two','store','active');
    insert into hi.connection(customer_id,channel,scope_id,id,platform,account_ref,secret_locator,generation,api_revision,grants_list,valid_from)
    values (1,'dtc','{s1}','{c1}','shopify','act-1','local-none',1,'fixture','{{}}','2026-01-01'),(1,'dtc','{s2}','{c2}','shopify','act-2','local-none',1,'fixture','{{}}','2026-01-01');
    insert into hi.subject(customer_id,channel,scope_id,id,kind,sn,opaque_ref,key_version,started_at,expires_at)
    select 1,'dtc',s::uuid,id::uuid,k,sn,id::bytea,1,'2026-01-01','2027-01-01' from (values
    ('{s1}','{p1}','person',null),('{s1}','{p2}','person',null),('{s2}','{p3}','person',null),
    ('{s1}','{session}','session','SHARED-LOCAL'),('{s1}','{parallel}','session','SHARED-LOCAL')) v(s,id,k,sn);
    insert into hi.external_identity(customer_id,channel,scope_id,person_id,connection_id,provider,account_ref,id_namespace,key_version,key_digest,proof_ref,verified_at,available_at,valid_from,revision)
    select 1,'dtc',s::uuid,p::uuid,c::uuid,'shopify',account,'customer',1,extensions.digest(remote,'sha256'),gen_random_uuid(),'2026-01-01','2026-01-01','2026-01-01',1 from (values
    ('{s1}','{p1}','{c1}','act-1','1001'),('{s2}','{p3}','{c2}','act-2','1001'),('{s1}','{p2}','{c1}','act-1','1002')) v(s,p,c,account,remote);
    commit;""")
    for label,sc,p in [('store one',s1,p1),('store two',s2,p3)]:
        record("same remote number resolves inside "+label,q(f"select person_id from hi.external_identity where scope_id='{sc}' and key_digest=extensions.digest('1001','sha256')"),p)
    q(f"insert into public.hommio_product(customer_id,channel,external_id,title,source_scope_id) values (1,'dtc','local-same-number','First store item','{s1}')")
    e=lab.sql(db,f"\\set VERBOSITY verbose\ninsert into public.hommio_product(customer_id,channel,external_id,title,source_scope_id) values (1,'dtc','local-same-number','Second store item','{s2}')")
    record("legacy catalog denies second same-ID store insert",e.returncode!=0 and '23505' in e.stderr,True)
    record("first product unchanged",q("select title from hommio_product where external_id='local-same-number'"),'First store item')
    def bind(sid,person,day,rev,prev=None):
        ident=uid("binding-"+str(rev)+sid)
        return f"""insert into hi.binding(customer_id,channel,scope_id,id,session_id,person_id,connection_id,verified_at,available_at,expires_at,revision,proof_ref,replaces_id)
        values(1,'dtc','{s1}','{ident}','{sid}','{person}','{c1}','2026-12-{day}','2026-12-{day}','2027-01-01',{rev},gen_random_uuid(),{("'"+prev+"'") if prev else 'null'})"""
    q('begin;'+bind(session,p1,'01',1)+';'+bind(parallel,p1,'01',1)+';commit;')
    b1=uid("binding-1"+session)
    q(f"begin;update hi.binding set revoked_at='2026-12-10' where id='{b1}';"+bind(session,p2,'10',2,b1)+';commit;')
    def read(sid,when):
        return q(f"select person_id from hi.binding where scope_id='{s1}' and session_id='{sid}' and verified_at<='{when}' and available_at<='{when}' and expires_at>'{when}' and (revoked_at is null or revoked_at>'{when}')")
    record("same card, old person before change",read(session,'2026-12-09'),p1)
    record("same card, new person at change",read(session,'2026-12-10'),p2)
    record("independent device keeps original person",read(parallel,'2026-12-10'),p1)
    b2=uid("binding-2"+session)
    q(f"begin;update hi.binding set revoked_at='2026-12-12' where id='{b2}';"+bind(session,p1,'13',3,b2)+';commit;')
    record("signed-out interval has no active person",read(session,'2026-12-12'),'')
    record("rebind keeps all three historical revisions",q(f"select count(*) from hi.binding where session_id='{session}'"),'3')
    record("same person resolved on rebind",read(session,'2026-12-14'),p1)
    record("shared facts not retroactively assigned",q(f"select count(*) from hi.receipt_attribution where person_id in ('{p1}','{p2}','{p3}')"),'0')
    for role in ['anon','authenticated','service_role']:
        err=lab.sql(db,f"\\set VERBOSITY verbose\nset session authorization authenticator;set role {role};select count(*) from hi.binding;")
        record("private bindings closed to "+role,err.returncode!=0 and '42501' in err.stderr,True)
    record("all private partitions and tables force RLS",q("select count(*) filter(where relrowsecurity and relforcerowsecurity)||'/'||count(*) from pg_class where relnamespace='hi'::regnamespace and relkind in ('r','p')"),'60/60')
    record("public card/session cleanup executable as backend only",q("select string_agg(has_function_privilege(role,'public.hommio_disconnect_card_session(bigint,text,text)','execute')::text,',' order by role) from (values('anon'),('authenticated'),('service_role')) a(role)"),'false,false,true')

def start():
    global db,result,q
    lab.require_local(template)
    db='h02t_exit_'+uuid.uuid4().hex[:10]
    lab.query(template,"create database "+db+" template "+template)
    lab.require_local(db)
    dbfile.write_text(db)
    result={'database':db,'utc':datetime.now(timezone.utc).isoformat(),'checks':{}}
    q=lambda s:lab.query(db,s)
    prepare()
    identities()
    print(db, len(result['checks']), 'scoped database checks passed')

if __name__=='__main__':start()
