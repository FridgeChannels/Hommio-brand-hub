const fs=require('node:fs'),path=require('node:path'),{chromium}=require(process.cwd()+'/node_modules/playwright');
(async()=>{
 const here=path.resolve('docs/intelligence/2026-12-17');
 const demo=process.argv.includes('--demo');
 const sn=demo?'DEMO-P0A-QA':'SHARED-LOCAL';
 const run=JSON.parse(fs.readFileSync(path.join(here,'local-drill-result.json'))).runtime;
 const cred=JSON.parse(fs.readFileSync(path.join(run,'stack-runtime/manual-card',demo?'demo-p0a-login.json':'test-brand-login.json')));
 const hub='http://127.0.0.1:4180',ui='http://127.0.0.1:5173',card='/p/'+sn,api='/api/consumer/cards/'+sn;
 const b=await chromium.launch({channel:'chrome'});
 const out={time:new Date().toISOString(),project:'h02t-handson',customer:demo?9017:1,channel:'dtc',sn,consumer:{},brand:{},api:{}};
 try{
 for(const role of ['consumer','brand']){
 const origin=role==='consumer'?ui:hub,ctx=await b.newContext({serviceWorkers:'block',viewport:role==='consumer'?{width:390,height:844}:{width:1390,height:900}});
 await ctx.route('**/*',r=>{const u=new URL(r.request().url()),method=r.request().method();
 return u.origin===origin && (['GET','HEAD'].includes(method)||(role==='brand'&&u.pathname==='/api/auth/login'&&method==='POST'))?r.continue():r.abort();});
 const page=await ctx.newPage();page.setDefaultTimeout(6500);
 if(role==='brand'){
 await page.goto(origin+'/login?redirectedFrom=/brand/analytics');
 await page.locator('input[type=email]').fill(cred.email);await page.locator('input[type=password]').fill(cred.password);await page.locator('button[type=submit]').click();
 await page.waitForURL(origin+'/brand/analytics');
 }
 const paths=role==='consumer'?[card,card+'/shopping/recipes',card+'/community',card+'/coupons',card+'/coupons?tab=earn']:
 ['/brand/analytics','/brand/resources/products','/brand/settings/for-you','/brand/magnets/campaigns','/brand/resources/rewards','/brand/resources/recipes','/brand/resources/community','/brand/resources/surveys'];
 for(const url of paths){
 const errors=[];const onErr=e=>errors.push(e.message.slice(0,90));page.on('pageerror',onErr);
 const res=await page.goto(origin+url,{waitUntil:'domcontentloaded'});
 await page.waitForLoadState('networkidle',{timeout:3200}).catch(()=>{});
 const data=await page.evaluate(()=>({t:document.body.innerText.split('\n').map(s=>s.trim()).filter(Boolean),heads:[...document.querySelectorAll('h1,h2,h3')].filter(x=>x.getClientRects().length).map(x=>x.textContent.trim()),images:[...document.querySelectorAll('.rec-photo img')].map(x=>({loaded:x.complete&&x.naturalWidth>0,src:x.getAttribute('src')}))}));
 let idx=data.t.indexOf('DTC');if(role==='brand'&&idx>=0)data.t=data.t.slice(idx+1);
 if(url==='/brand/analytics')data.t=data.t.filter((s,i,a)=>/Product impressions|Recommendation clicks|DTC jump|First store item|Fixture vanilla|Vanilla Oat Bites|Cocoa Oat Bites|Survey submissions|Completed submissions|Published & visible content|Vanilla notes|Pantry vanilla tips|Impressions|Product Clicks|Coupons issued|Coupons used|Orders|Awaiting data source/i.test(s)||i&&/^(Product impressions|Recommendation clicks|DTC jump|Survey submissions|Published & visible content|Impressions|Product Clicks|Coupons issued|Coupons used)$/i.test(a[i-1]));
 out[role][url]={http:res.status(),heads:data.heads.slice(0,40),text:data.t.join(' · ').replace(/LOCAL-DEMO-\d+/g,'[local demo code]').substring(0,1450),images:data.images,errors};
 page.removeListener('pageerror',onErr);
 }
 const ends=role==='consumer'?[api,api+'/shopping',api+'/records',api+'/community',api+'/earn-actions',api+'/earn-surveys',api+'/me']:[
 '/api/admin/products?view=catalog&channel=dtc','/api/admin/for-you?view=products&channel=dtc','/api/admin/campaigns?view=live&channel=dtc','/api/admin/coupons?view=live&channel=dtc',
 '/api/admin/recipes?view=published&scope=list&channel=dtc','/api/admin/community?view=live&channel=dtc','/api/admin/surveys?view=live&channel=dtc'];
 for(const endpoint of ends){
 const res=await ctx.request.get(origin+endpoint),v=await res.json().catch(()=>({}));const fields={};
 function list(a){return {count:a.length,labels:a.slice(0,6).map(x=>x?.title||x?.name||x?.label).filter(Boolean)}}
 for(const [k,val] of Object.entries(v)){
 if(Array.isArray(val)) fields[k]=list(val);
 else if(['points','hasReadyCoupon','state','connected','canConnect','error','sample'].includes(k))fields[k]=val;
 else if(val&&typeof val==='object')for(const [kk,vv] of Object.entries(val))if(Array.isArray(vv))fields[k+'.'+kk]=list(vv);
 }
 if(endpoint===api+'/community')fields.saved=v.posts?.map(x=>({title:x.title,saved:x.saved,hasProduct:!!x.product}));
 out.api[endpoint]={http:res.status(),fields};}
 await ctx.close();}
 fs.writeFileSync(path.join(here,process.argv.includes('--commerce')?'p0a-commerce-brand.json':demo?'p0a-demo-readback.json':'p0a-surface-readback.json'),JSON.stringify(out,null,2)+'\n');
 for(const kind of ['consumer','brand']) for(const [key,val] of Object.entries(out[kind]))console.log(key,val.text.substring(0,720),val.errors);
 console.log(JSON.stringify(out.api).slice(0,2700));
 }finally{await b.close();}
})().catch(e=>{console.error(e.message);process.exitCode=1;});
