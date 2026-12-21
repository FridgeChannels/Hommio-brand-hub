// Compare captured UI requests with committed rows, the consumer detail and the authorized brand report.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {execFileSync}=require('node:child_process'),{chromium}=require('playwright');
const read=f=>JSON.parse(fs.readFileSync(path.join(__dirname,f)));
const sql=q=>execFileSync('/private/tmp/hommio-p0a-db',['-c',q],{encoding:'utf8'}).trim();
const run=read('p0a-commerce-store-browser.json');
const ids=run.events.map(e=>e.id);
assert.equal(new Set(ids).size,10);
assert.ok(ids.every(id=>/^[0-9a-f-]{36}$/.test(id)));
const events=JSON.parse(sql(`select jsonb_agg(to_jsonb(r) order by occurred_at) from (
 select id,sn,customer_id,channel,name,occurred_at,properties from public.hommio_event
 where id=any(array['${ids.join("','")}']::uuid[])) r`));
assert.equal(events.length,10);
for(const expected of run.events){
 const actual=events.find(e=>e.id===expected.id);
 assert.equal(expected.http,200);assert.equal(actual.sn,run.card);assert.equal(actual.customer_id,9017);assert.equal(actual.channel,'dtc');
 assert.equal(actual.name,expected.name);
 for(const [k,v] of Object.entries(expected.properties))assert.equal(String(actual.properties[k]),String(v),k);
 assert.equal(actual.properties.store.basis,'card_route');
 assert.equal(actual.properties.store.store_ref,'hommio-p0a-demo.myshopify.com');
 assert.equal(actual.properties.external_product_id,'gid://shopify/Product/90171');
}
const scope=events[0].properties.store;
for(const e of events)assert.deepEqual(e.properties.store,scope);
const productId=events[0].properties.product_id;
const summary=JSON.parse(sql(`select jsonb_object_agg(name,n) from
 (select name,count(*) n from public.hommio_event where id=any(array['${ids.join("','")}']::uuid[]) group by name) g`));
assert.deepEqual(summary,{product_impression:4,recommendation_click:2,cart_add:1,cart_remove:1,cart_quantity_change:2});
const hub='http://127.0.0.1:4180', ui='http://127.0.0.1:5173';
(async()=>{
 const b=await chromium.launch({channel:'chrome'});try{
  const brand=await b.newContext(),guest=await b.newContext();
  await brand.route('**/*',r=>new URL(r.request().url()).origin===hub?r.continue():r.abort());
  const page=await brand.newPage();
  const creds=JSON.parse(fs.readFileSync(path.join(read('local-drill-result.json').runtime,'stack-runtime/manual-card/demo-p0a-login.json')));
  await page.goto(hub+'/login?redirectedFrom=/brand/analytics');
  await page.locator('input[type=email]').fill(creds.email);await page.locator('input[type=password]').fill(creds.password);
  await page.locator('button[type=submit]').click();await page.waitForURL('**/brand/analytics');
  const rank=page.getByRole('region',{name:'Product ranking'}).getByRole('row').filter({hasText:'Vanilla Oat Bites'});
  await rank.waitFor();const brandCells=await rank.locator('th,td').allTextContents();
  assert.equal(brandCells[0].trim(),'Vanilla Oat Bites');assert.ok(Number(brandCells[1])>=4);assert.ok(Number(brandCells[2])>=2);
  const detail=await guest.request.get(ui+'/api/consumer/cards/'+run.card+'/product?productId='+productId);
  assert.equal(detail.status(),200);const item=(await detail.json()).product;
  assert.equal(item.id,productId);assert.equal(item.title,brandCells[0].trim());
  const report={at:new Date().toISOString(),sn:run.card,productId,externalId:events[0].properties.external_product_id,scope,
    summary,repeatId:run.replayed,consumer:item.title,brandRanking:brandCells,events};
  fs.writeFileSync(path.join(__dirname,'p0a-commerce-store-audit.json'),JSON.stringify(report,null,2)+'\n');
  console.log(JSON.stringify({productId,summary,store:scope.store_ref,brandCells}));
 }finally{await b.close();}
})().catch(e=>{console.error(e.message);process.exitCode=1;});
