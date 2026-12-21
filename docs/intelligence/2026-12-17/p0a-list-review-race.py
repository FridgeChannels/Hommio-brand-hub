"""Two real sessions approve the same synthetic Cocoa alias; preserve both audit decisions."""
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path
from uuid import uuid4
import json
import subprocess
import time

here = Path(__file__).resolve().parent
tag = uuid4().hex[:12]
alias = 'QA concurrent approval ' + tag
shop = 'hommio-p0a-demo.myshopify.com'
product = '90170000-0000-4000-8000-000000000002'
target = f"9017,'{shop}','{product}'"
writer, reader = 'review_first_'+tag, 'review_second_'+tag


def sql(query):
    r = subprocess.run(['/private/tmp/hommio-p0a-db','-c',query],capture_output=True,text=True,timeout=20)
    if r.returncode:
        raise RuntimeError(r.stderr.strip())
    return r.stdout.strip()


revision = int(sql(f"select public.hommio_list_product_demand({target})->>'catalogRevision'"))
actor = '(select auth_user_id from public.customer where id=9017)'


def review(state, expected):
    return f"select public.hommio_review_list_label({target},{actor},'{alias}','product_name','{state}',{expected},{revision})"


key = f"""select hashtextextended(concat_ws('/',o.id,d.id,encode(extensions.digest(hi.list_label_key('{alias}'),'sha256'),'hex')),2049)
from hi.active_catalog_object o join hi.definition d using(customer_id,channel,scope_id)
where o.customer_id=9017 and o.product_id='{product}' and o.kind='product' and d.namespace='shopping.match' and d.code='product_name'"""
barrier = f"""do $$ declare deadline timestamptz:=clock_timestamp()+interval '10 seconds';begin loop
 perform pg_stat_clear_snapshot();exit when exists(select from pg_stat_activity where application_name='{reader}' and wait_event_type='Lock');
 if clock_timestamp()>deadline then raise exception 'second session did not wait';end if;perform pg_sleep(.025);end loop;end $$;"""
try:
    with ThreadPoolExecutor(2) as pool:
        first=pool.submit(sql, f"begin;set local application_name='{writer}';select pg_advisory_xact_lock(({key}));{barrier}{review('approved',0)};commit;")
        deadline=time.monotonic()+8
        while sql(f"select exists(select from pg_stat_activity where application_name='{writer}' and wait_event='PgSleep')")!='t':
            if time.monotonic()>deadline:raise RuntimeError('first session failed to acquire review lock')
            time.sleep(.03)
        second=pool.submit(sql,f"begin;set local application_name='{reader}';set local statement_timeout='14s';{review('approved',0)};commit;")
        a,b=json.loads(first.result()),json.loads(second.result())
        assert (a['state'],b['state'])==('saved','unchanged') and a['id']==b['id']
finally:
    state=json.loads(sql(f"select public.hommio_list_product_demand({target})"))
    match=next((r for r in state['reviews'] if r['label']==alias and r['state']=='approved'),None)
    if match:
        assert json.loads(sql(review('rejected',match['revision'])))['state']=='saved'
result={'at':datetime.now(timezone.utc).isoformat(),'first':a['state'],'second':b['state'],'sameReview':a['id']==b['id'],'testAliasWithdrawn':True}
(here/'p0a-list-review-race.json').write_text(json.dumps(result,indent=2)+'\n')
print(result)
