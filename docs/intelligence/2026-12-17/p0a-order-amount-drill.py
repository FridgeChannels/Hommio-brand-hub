import json, time
from datetime import datetime,timedelta,timezone
def run(here,sql,step,steps,body):
    shop='hommio-p0a-demo.myshopify.com'
    order='74001709'
    def detail():
        return json.loads(sql(f"select public.hommio_order_amount_detail(9017,'{shop}','{order}');"))
    def payload(state,refunds):
        data=body(order,state,True)
        data['updated_at']=datetime.fromtimestamp(float(sql("select extract(epoch from clock_timestamp());")),timezone.utc).isoformat()
        data.update(currency='USD',total_price='35.50',refunds=refunds,line_items=[
            dict(id='5091',product_id='90171',variant_id='90171001',quantity=2),
            dict(id='5092',product_id='90172',variant_id='90172001',quantity=1)])
        return data
    def tx(id,status,amount):
        return dict(id=id,order_id=order,kind='refund',status=status,amount=amount,currency='USD')
    r=dict(id='8109',order_id=order,refund_line_items=[dict(line_item_id='5092',quantity=1)])
    trace=[]
    paid=payload('paid',[])
    paid['updated_at']=(datetime.fromisoformat(paid['updated_at'])+timedelta(seconds=1)).isoformat()
    step('source time ahead',paid,0,expected=500,topic='orders/paid')
    time.sleep(1.1)
    step('same signed message after source time',paid,1,topic='orders/paid')
    assert detail()['successfulRefunds']=={'USD':'0.00'};trace.append(detail())
    missing=payload('partially_refunded',[r]);step('missing transactions',missing,1)
    assert detail()['successfulRefunds'] is None and detail()['refundLines'][0]['product']=='90172';trace.append(detail())
    success=payload('partially_refunded',[dict(r,transactions=[tx('9101','success','7.15'),tx('9102','success','0.10'),
                       tx('9103','pending','2.00'),tx('9104','failure','3.00')])])
    step('two successful amounts',success,1)
    final=detail()
    assert final['total']=={'currency':'USD','amount':'35.50'} and final['successfulRefunds']=={'USD':'7.25'}
    assert final['refundLines']==[{'line':'5092','quantity':1,'product':'90172','variant':'90172001'}]
    step('retry unchanged body',success,0);step('late older paid body',paid,0)
    assert detail()==final;trace.append(final)
    latest=json.loads(sql(f"""select jsonb_build_object('receipt',v.receipt_id,'fact',v.fact_id,'observations',count(a.digest),'knownAt',max(a.known_at))
    from hi.shop_order_versions(9017,'{shop}',statement_timestamp(),'{order}') v join hi.shop_order_amount a on a.receipt_id=v.receipt_id
    group by v.receipt_id,v.fact_id;"""))
    assert latest['observations']==1
    (here/'p0a-order-amount-http.json').write_text(json.dumps(dict(order=order,trace=trace,receipts=steps,latest=latest),indent=2)+'\n')
    print(json.dumps(final),latest)
