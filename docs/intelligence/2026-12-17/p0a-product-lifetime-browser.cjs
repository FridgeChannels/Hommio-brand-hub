const {chromium}=require('playwright');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {execFileSync}=require('node:child_process'),{randomUUID}=require('node:crypto');
const hub='http://127.0.0.1:4180',consumer='http://127.0.0.1:5173';
const db=q=>execFileSync('/private/tmp/hommio-p0a-db',['-c',q],{encoding:'utf8'}).trim();
const id=randomUUID(),gid='gid://shopify/Product/'+BigInt('0x'+id.slice(0,8)).toString()+'8125';
const sc=db("select scope_id from hi.scope where customer_id=9017 and channel='dtc' and state='active' and store_ref='hommio-p0a-demo.myshopify.com'");
assert.match(sc,/^[a-f0-9-]{36}$/);
function project(title){
 assert.ok(['Lifecycle first','Lifecycle second'].includes(title));
 return JSON.parse(db(`begin;insert into public.hommio_product(id,customer_id,channel,source_scope_id,external_id,title,status,handle,quikr_source)
 values('${id}',9017,'dtc','${sc}','${gid}','${title}','active','life-${id}','https://hommio-p0a-demo.myshopify.com/products/life-${id}');select hi.refresh_catalog_product(9017,'dtc','${sc}','${id}');commit;`));
}
const remove=()=>db(`delete from public.hommio_product where id='${id}' and customer_id=9017 and source_scope_id='${sc}' and external_id='${gid}'`);
(async()=>{
 const browser=await chromium.launch({channel:'chrome'});try{
  const owner=await browser.newContext(),guest=await browser.newContext();
  await owner.route('**/*',r=>new URL(r.request().url()).origin===hub?r.continue():r.abort());
  const login=await owner.newPage(),runtime=JSON.parse(fs.readFileSync(path.join(__dirname,'local-drill-result.json'))).runtime;
  const creds=JSON.parse(fs.readFileSync(path.join(runtime,'stack-runtime/manual-card/demo-p0a-login.json')));
  await login.goto(hub+'/login');await login.locator('input[type=email]').fill(creds.email);await login.locator('input[type=password]').fill(creds.password);
  await login.locator('button[type=submit]').click();await login.waitForURL(hub+'/brand/**');
  async function read(label){
   const [a,b]=await Promise.all([owner.request.get(hub+'/api/admin/products?channel=dtc&view=catalog'),
    guest.request.get(consumer+'/api/consumer/cards/DEMO-P0A-QA/product?productId='+id)]);
   assert.equal(a.status(),200);const match=(await a.json()).products.filter(p=>p.id===gid);
   assert.equal(match.length,label?1:0);assert.equal(b.status(),label?200:404);
   if(label){assert.equal(match[0].title,label);assert.equal((await b.json()).product.title,label);}
   return {brandRows:match.length,cardHttp:b.status(),title:label};
  }
  const first=project('Lifecycle first');const original=await read('Lifecycle first');
  remove();const absent=await read(null);
  const second=project('Lifecycle second');assert.notEqual(second.object,first.object);const rebuilt=await read('Lifecycle second');
  const history=JSON.parse(db(`select jsonb_agg(jsonb_build_object('object',o.id,'linked',o.live_product_id is not null,'withdrawn',o.withdrawn_at is not null,'title',r.published_fields->>'title')
   order by r.available_at) from hi.object o join hi.object_revision r on (r.customer_id,r.channel,r.scope_id,r.object_id,r.revision)=(o.customer_id,o.channel,o.scope_id,o.id,o.revision)
   where o.customer_id=9017 and o.scope_id='${sc}' and o.product_id='${id}'`));
  assert.deepEqual(history.map(r=>[r.linked,r.withdrawn,r.title]),[[false,true,'Lifecycle first'],[true,false,'Lifecycle second']]);
  remove();await read(null);
  fs.writeFileSync(path.join(__dirname,'p0a-product-lifetime-result.json'),JSON.stringify({at:new Date().toISOString(),id,gid,original,absent,rebuilt,history,fixtureRemoved:true},null,2)+'\n');
  console.log(JSON.stringify({original,absent,rebuilt,oldObject:first.object,newObject:second.object}));
 }finally{remove();await browser.close();}
})().catch(e=>{console.error(e.message);process.exitCode=1});
