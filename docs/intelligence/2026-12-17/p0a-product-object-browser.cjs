const {chromium}=require('playwright');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{execFileSync}=require('node:child_process');
const hub='http://127.0.0.1:4180',ui='http://127.0.0.1:5173';
(async()=>{
 const browser=await chromium.launch({channel:'chrome'});try{
  const ctx=await browser.newContext();await ctx.route('**/*',r=>[hub,ui].includes(new URL(r.request().url()).origin)?r.continue():r.abort());
  const owner=await ctx.newPage(),runtime=JSON.parse(fs.readFileSync(path.join(__dirname,'local-drill-result.json'))).runtime;
  const creds=JSON.parse(fs.readFileSync(path.join(runtime,'stack-runtime/manual-card/demo-p0a-login.json')));
  await owner.goto(hub+'/login');await owner.locator('input[type=email]').fill(creds.email);await owner.locator('input[type=password]').fill(creds.password);
  await owner.locator('button[type=submit]').click();await owner.waitForURL(hub+'/brand/**');
  const res=await ctx.request.get(hub+'/api/admin/products?view=catalog&channel=dtc');assert.equal(res.status(),200);
  const {products}=await res.json();
  const readback=JSON.parse(execFileSync('/private/tmp/hommio-p0a-db',['-c',`select jsonb_agg(jsonb_build_object('id',o.product_id,'object',o.id,'revision',o.revision,
  'scope',o.scope_id,'externalId',r.published_fields->'externalId','title',r.published_fields->'title','price',r.published_fields->'displayPrice','inventory',r.published_fields->'inventory','currency',r.published_fields->'currency')
  order by o.product_id) from hi.object o join hi.object_revision r on (r.customer_id,r.channel,r.scope_id,r.object_id,r.revision)=(o.customer_id,o.channel,o.scope_id,o.id,o.revision)
  where o.customer_id=9017 and o.channel='dtc' and o.kind='product' and o.product_detached_at is null and o.product_id in ('90170000-0000-4000-8000-000000000001','90170000-0000-4000-8000-000000000002')`],{encoding:'utf8'}));
  assert.equal(readback.length,2);
  const anonymous=await browser.newContext();
  for(const item of readback){
    const original=products.find(p=>p.id===item.externalId);assert.ok(original);
    const product=await anonymous.request.get(ui+'/api/consumer/cards/DEMO-P0A-QA/product?productId='+item.id);
    assert.equal(product.status(),200);const consumer=(await product.json()).product;
    assert.equal(original.title,item.title);assert.equal(consumer.title,item.title);
    assert.equal(String(original.price),item.price);assert.equal(String(consumer.price),item.price);
    assert.equal(item.inventory,null);assert.equal(item.currency,null);
    item.brandTitle=original.title;item.consumerTitle=consumer.title;item.consumerPrice=consumer.price;
  }
  fs.writeFileSync(path.join(__dirname,'p0a-product-object-result.json'),JSON.stringify({date:new Date().toISOString(),products:readback},null,2)+'\n');
  console.log(readback.map(p=>p.title+' '+p.price).join(', '));
 }finally{await browser.close();}
})().catch(e=>{console.error(e.message);process.exitCode=1});
