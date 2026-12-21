"""Two real local DB connections. The first commits only after the second is observed waiting on a lock."""
import json
import subprocess
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path
from uuid import uuid4

here=Path(__file__).resolve().parent
db=['docker','--host','unix:///Users/markbai/.colima/h02t/docker.sock','exec','supabase_db_h02t-handson','psql','-U','supabase_admin','-d','postgres','-XqAt','-v','ON_ERROR_STOP=1','-c']

def sql(q):
    return subprocess.check_output(db+[q],text=True,timeout=18).strip()

sc=sql("select scope_id from hi.scope where customer_id=9017 and channel='dtc' and store_ref='hommio-p0a-demo.myshopify.com' and scope_kind='store'")
results=[]
for order in ['project_then_delete','delete_then_project']:
    pid=str(uuid4()); serial=int(pid.replace('-','')[:13],16); reader='catalog_reader_'+pid[:8]; writer='catalog_writer_'+pid[:8]
    sql(f"insert into public.hommio_product(id,customer_id,channel,source_scope_id,external_id,title,status) values('{pid}',9017,'dtc','{sc}','gid://shopify/Product/{serial}','Concurrent fixture','active')")
    project=f"select hi.refresh_catalog_product(9017,'dtc','{sc}','{pid}');"
    remove=f"delete from public.hommio_product where customer_id=9017 and id='{pid}';"
    first,second=(project,remove) if order=='project_then_delete' else (remove,project)
    barrier=f"""do $$ declare deadline timestamptz:=clock_timestamp()+interval '10 seconds'; begin loop
    perform pg_stat_clear_snapshot(); exit when exists(select from pg_stat_activity where application_name='{reader}' and wait_event_type='Lock');
    if clock_timestamp()>deadline then raise exception 'second connection never blocked'; end if;
    perform pg_sleep(0.025); end loop; end $$;"""
    try:
        with ThreadPoolExecutor(2) as pool:
            f=pool.submit(sql,f"begin;set local application_name='{writer}';{first}{barrier}commit;")
            deadline=time.monotonic()+6
            while sql(f"select exists(select from pg_stat_activity where application_name='{writer}' and wait_event='PgSleep')")!='t':
                if time.monotonic()>deadline:raise RuntimeError('first connection did not reach barrier')
                time.sleep(.03)
            s=pool.submit(sql,f"begin;set local application_name='{reader}';set local statement_timeout='12s';{second}commit;")
            r1,r2=f.result(),s.result()
        status=json.loads(r1 or r2)['state']
        history=json.loads(sql(f"""select jsonb_build_object('live',count(live_product_id),'history',count(id),
        'detached',count(product_detached_at)) from hi.object where customer_id=9017 and scope_id='{sc}' and product_id='{pid}'"""))
        n=int(order=='project_then_delete')
        assert status==('observed' if n else 'unavailable') and history==dict(live=0,history=n,detached=n)
        results.append(dict(order=order,waiting_connection_observed=True,processor=status,**history))
    finally:
        sql(remove)
(here/'p0a-product-race-result.json').write_text(json.dumps(dict(at=datetime.now(timezone.utc).isoformat(),orders=results),indent=2)+'\n')
print(results)
