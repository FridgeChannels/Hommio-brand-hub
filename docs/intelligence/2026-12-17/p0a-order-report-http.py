"""Loopback only; authenticate synthetic order updates with an ephemeral key in the isolated Vault."""
from datetime import datetime, timezone
import base64, hmac, http.client, json, secrets, subprocess, sys
from pathlib import Path

here = Path(__file__).resolve().parent
shop = 'hommio-p0a-demo.myshopify.com'
tenant, secret = secrets.token_hex(24), secrets.token_hex(32)
ref = 'SHOPIFY_WEBHOOK_SECRET_REF_9017'
def sql(q):
    p=subprocess.run(['/private/tmp/hommio-p0a-db','-f','-'],input=q,text=True,capture_output=True)
    if p.returncode:
        raise RuntimeError(p.stderr.replace(secret,'[redacted]').replace(tenant,'[redacted]'))
    return p.stdout.strip()
def send(body, topic='orders/updated',valid=True):
    data=json.dumps(body).encode()
    signature=base64.b64encode(hmac.digest((secret if valid else 'test-negative').encode(),data,'sha256')).decode()
    conn=http.client.HTTPConnection('127.0.0.1',4180,timeout=8)
    try:
        conn.request('POST','/webhooks/shopify/'+tenant+'/orders-payment',data,{'Content-Type':'application/json',
                    'X-Shopify-Shop-Domain':shop,'X-Shopify-Topic':topic,'X-Shopify-Hmac-Sha256':signature})
        r=conn.getresponse();r.read();return r.status
    finally: conn.close()
def body(order,state,guest=False):
    return dict(id=order, updated_at=datetime.now(timezone.utc).isoformat(),financial_status=state, cancelled_at=None,
                customer=None if guest else dict(id='8809017'),line_items=[dict(id='501',product_id='90171',variant_id='90171001',quantity=2)])
def report():
    return json.loads(sql("select public.hommio_shop_order_report(9017,'"+shop+"',null);"))
def count(order):
    return int(sql("select count(*) from hi.receipt where customer_id=9017 and source_kind='shop_order_state' and origin_action_ref='"+order+"';"))
steps=[]
def step(label,payload,delta,expected=200,**kwargs):
    n=count(payload['id']); code=send(payload,**kwargs);after=count(payload['id'])
    assert code==expected and after-n==delta,(label,code,after-n)
    steps.append(dict(step=label,http=code,added=after-n,report=report()))
sql(f"""begin;
do $$ begin
 if exists(select from vault.secrets where name='{ref}') or not exists(select from public.customer_shopify_config
 where customer_id=9017 and shop_domain='{shop}' and status='active' and webhook_tenant_key is null for update)
 then raise exception 'Isolated QA signing fixture already occupied'; end if;
 perform public.fc_vault_store_secret('{ref}','{secret}');
 update public.customer_shopify_config set webhook_tenant_key='{tenant}' where customer_id=9017 and shop_domain='{shop}';
end $$;
commit;""")
try:
    if '--amounts' in sys.argv:
        from importlib.util import spec_from_file_location, module_from_spec
        spec=spec_from_file_location('amount_drill',here/'p0a-order-amount-drill.py')
        drill=module_from_spec(spec);spec.loader.exec_module(drill)
        drill.run(here,sql,step,steps,body)
    else:
        paid_id, refund_id='74001705','74001706'
        a=body(paid_id,'paid'); step('wrong signature',a,0,401,valid=False)
        step('unattributed paid order',a,1,topic='orders/paid')
        step('same notification',a,0,topic='orders/paid')
        b=body(refund_id,'paid',True)
        step('guest paid',b,1,topic='orders/paid')
        step('guest partially refunded',body(refund_id,'partially_refunded',True),1)
        step('guest fully refunded',body(refund_id,'refunded',True),1)
        step('older paid replay',b,0)
        assert steps[-1]['report']['states'].get('paid',0)>=1 and steps[-1]['report']['states'].get('refunded',0)>=1
        rows=json.loads(sql("""select jsonb_agg(jsonb_build_object('order',r.origin_action_ref,'receipt',r.id,'fact',f.id,'sourceAt',r.occurred_at,
        'knownAt',r.received_at,'party',r.primary_subject,'customer',f.properties->'customerId','state',f.properties->>'status','lines',f.properties->'lines') order by r.received_at)
        from hi.receipt r join hi.fact f on (r.customer_id,r.channel,r.scope_id,r.id,r.received_at)=(f.customer_id,f.channel,f.scope_id,f.receipt_id,f.received_at)
        where r.customer_id=9017 and r.source_kind='shop_order_state' and r.origin_action_ref in ('74001705','74001706');"""))
        assert all(r['party'] is None and r['lines'][0]['quantity']==2 for r in rows)
        assert all(r['customer'] is None for r in rows if r['order']==refund_id)
        points=int(sql("select count(*) from public.hommio_purchase_intent where customer_id=9017 and order_id in ('74001705','74001706');"))
        assert points==0
        (here/'p0a-order-report-http.json').write_text(json.dumps(dict(shop=shop,steps=steps,rows=rows,linkedPurchaseIntents=points),indent=2)+'\n')
        print([ (s['step'],s['http'],s['added']) for s in steps ], 'observed',report(),flush=True)
finally:
    sql(f"""begin;
    update public.customer_shopify_config set webhook_tenant_key=null where customer_id=9017 and shop_domain='{shop}' and webhook_tenant_key='{tenant}';
    delete from vault.secrets where name='{ref}' and id in (select id from vault.decrypted_secrets where name='{ref}' and decrypted_secret='{secret}');
    commit;""")
