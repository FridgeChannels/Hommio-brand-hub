const assert = require('node:assert/strict');
const { randomInt, randomUUID } = require('node:crypto');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const hub = 'http://127.0.0.1:4180', auth = 'http://127.0.0.1:58531/auth/v1/admin/users';
const sql = query => execFileSync('/private/tmp/hommio-p0a-db', ['-c',query], {encoding:'utf8'}).trim();
const runtime = JSON.parse(fs.readFileSync(path.join(__dirname,'local-drill-result.json'))).runtime;
const key = JSON.parse(fs.readFileSync(path.join(runtime,'stack-runtime/manual-card/local-keys.json'))).SERVICE_ROLE_KEY;
const headers = {Authorization:'Bearer '+key,apikey:key,'Content-Type':'application/json'};
const brand = randomInt(700000000,900000000), shop = 'edit-'+brand+'.myshopify.com';
const id = randomUUID(), gid='gid://shopify/Product/'+brand;
const email='edit-'+brand+'@example.invalid', password=randomUUID();
const directory='/brand/resources/products', catalog='/api/admin/products?view=catalog&channel=dtc';
const result = {at:new Date().toISOString(),productId:id};
let user,fixture,browser;
(async()=>{
 try {
  assert.equal(sql("select exists(select from public.hommio_card where customer_id=9017 and sn='DEMO-P0A-QA')"),'t');
  const create = await fetch(auth,{method:'POST',headers,body:JSON.stringify({email,password,email_confirm:true})});
  assert.ok(create.ok,'Local test user registration '+create.status);
  user=(await create.json()).id;
  assert.match(user,/^[a-f0-9-]{36}$/);
  sql(`begin; insert into public.customer(id,nickname,status,auth_user_id) values(${brand},'Local editor QA',1,'${user}');
   insert into public.hommio_brand_setting(customer_id,brand_name) values(${brand},'Local editor QA');
   insert into public.customer_shopify_config(customer_id,shop_domain,access_token_ref,status) values(${brand},'${shop}','local-fixture-only','active');
   insert into hi.scope(customer_id,channel,provider,account_ref,store_ref,scope_kind,state) values(${brand},'dtc','shopify','local-edit','${shop}','store','active');
   insert into public.hommio_product(id,customer_id,channel,source_scope_id,external_id,title,status,quikr_source)
    select '${id}',${brand},'dtc',scope_id,'${gid}','QA Vanilla','active','https://${shop}/products/qa-vanilla'
    from hi.scope where customer_id=${brand};commit;`);
  fixture=true;
  browser=await chromium.launch({channel:'chrome'});
  const ctx=await browser.newContext({viewport:{width:1280,height:800}});
  await ctx.route('**/*',r=>new URL(r.request().url()).origin===hub?r.continue():r.abort());
  const first=await ctx.newPage(), second=await ctx.newPage();
  await first.goto(hub+'/login');
  await first.locator('input[type=email]').fill(email);await first.locator('input[type=password]').fill(password);
  await first.locator('button[type=submit]').click();await first.waitForURL('**/brand/**');
  // Measure the first real catalog title from navigation start; wait for a visible row.
  await first.goto(hub+directory,{waitUntil:'commit'});
  await first.locator('tbody').getByText('QA Vanilla',{exact:true}).first().waitFor();
  result.coldVisibleMs=Math.round(await first.evaluate(()=>performance.now()));
  const open=async page=>{
    await page.goto(hub+directory+'?detail='+encodeURIComponent(gid));
    return page.getByRole('dialog').getByLabel('Product name',{exact:true}).inputValue();
  };
  assert.deepEqual(await Promise.all([open(first),open(second)]),['QA Vanilla','QA Vanilla']);
  async function save(page,title){
    const drawer=page.getByRole('dialog');
    await drawer.getByLabel('Product name',{exact:true}).fill(title);
    const reply=page.waitForResponse(r=>r.url().includes('/api/admin/products?view=catalog') && r.request().method()==='POST');
    await drawer.getByRole('button',{name:'Save changes'}).click();
    return (await reply).status();
  }
  result.firstStatus=await save(first,'Vanilla revised');
  assert.equal(result.firstStatus,200);
  await first.getByText('Changes saved',{exact:true}).waitFor();
  result.staleStatus=await save(second,'Stale edit must not apply');
  assert.equal(result.staleStatus,409);
  await second.getByText('Product changed or is unavailable. Reopen the product.',{exact:true}).waitFor();
  await second.getByRole('dialog').getByRole('button',{name:'Cancel'}).click();
  await second.locator('tbody').getByText('Vanilla revised',{exact:true}).first().waitFor({timeout:3500});
  result.reopenedFresh=true;
  await first.goto(hub+'/brand/resources/rewards');
  const nav=first.locator('a[href="/brand/resources/products"]').first();
  await nav.waitFor();
  const start=performance.now();
  await nav.click();
  await first.locator('tbody').getByText('Vanilla revised',{exact:true}).first().waitFor();
  result.switchVisibleMs=Math.round(performance.now()-start);
  const stored=JSON.parse(sql(`select json_build_object('title',p.title,'featured',exists(select from public.hommio_product_list_item i where i.product_id=p.id and i.customer_id=p.customer_id)) from public.hommio_product p where id='${id}' and customer_id=${brand}`));
  assert.deepEqual(stored,{title:'Vanilla revised',featured:true});
  const brandRead=await ctx.request.get(hub+catalog);
  assert.equal(brandRead.status(),200);
  assert.equal((await brandRead.json()).products.find(p=>p.id===gid)?.title,stored.title);
  result.stored=stored;
  if(process.argv.includes('--amazon')){
    const seller='QA'+brand, account=randomUUID(), asin='B099999999';
    sql(`begin;insert into public.reorder_selling_account(id,customer_id,label,marketplace_code,marketplace_domain,marketplace_id,seller_id,storefront_url,status)
      values('${account}',${brand},'Local Amazon US','US','amazon.com','USM','${seller}','https://example.invalid/qa','active');
      insert into hi.scope(customer_id,channel,provider,account_ref,store_ref,scope_kind,state)
      values(${brand},'amazon','amazon','${seller}','${seller}','store','active');commit;`);
    const payload={p_customer:brand,p_account:account,p_seller:seller,p_marketplace:'USM',p_domain:'amazon.com',p_marketplace_code:'US',
      p_products:[{asin,title:'QA Amazon Vanilla',product_types:[],classifications:[]}],p_started_at:'2025-01-01T00:00:00Z'};
    async function submit(body){
      const response=await fetch('http://127.0.0.1:58531/rest/v1/rpc/hommio_save_amazon_catalog',
        {method:'POST',headers,body:JSON.stringify(body)});
      assert.equal(response.status,200); return response.json();
    }
    async function readOffer(){
      const r=await ctx.request.get(hub+'/api/admin/products?view=catalog&channel=amazon');
      assert.equal(r.status(),200);
      const row=(await r.json()).products.find(p=>p.asin===asin);
      assert.equal(row.sellerId,seller);
      return {status:row.status,title:row.title,market:row.marketplace};
    }
    const saved=await submit(payload), active=await readOffer();
    const removed=await submit({...payload,p_products:[],p_started_at:'2025-01-02T00:00:00Z'}), archived=await readOffer();
    assert.deepEqual(saved,{count:1,archived:0});assert.deepEqual(removed,{count:0,archived:1});
    assert.equal(active.title,'QA Amazon Vanilla');assert.equal(active.status,'active');assert.equal(active.market,'US');assert.equal(archived.status,'archived');
    result.amazon={saved,active,removed,archived};
  }
 }finally{
  if(browser) await browser.close();
  if(fixture) sql(`begin;delete from public.hommio_product_list where customer_id=${brand};delete from public.hommio_product where customer_id=${brand};delete from public.customer_shopify_config where customer_id=${brand};
   delete from public.hommio_amazon_catalog_sync where customer_id=${brand};delete from public.reorder_selling_account where customer_id=${brand};delete from hi.scope where customer_id=${brand};delete from public.hommio_brand_setting where customer_id=${brand};
   delete from public.customer where id=${brand} and auth_user_id='${user}';commit;`);
  if(user) assert.ok((await fetch(auth+'/'+user,{method:'DELETE',headers})).ok,'Local user cleanup');
 }
 assert.equal(sql(`select count(*) from public.customer where id=${brand}`),'0');
 result.fixtureRemoved=true;
 fs.writeFileSync(path.join(__dirname,process.argv.includes('--amazon')?'p0a-amazon-stores-http-result.json':'p0a-shopify-edit-browser-result.json'),JSON.stringify(result,null,2)+'\n');
 console.log(JSON.stringify(result));
})().catch(e=>{console.error(e.message);process.exitCode=1;});
