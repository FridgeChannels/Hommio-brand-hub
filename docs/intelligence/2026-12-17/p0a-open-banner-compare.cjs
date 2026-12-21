const {chromium}=require('playwright'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),{execFileSync}=require('node:child_process'),{randomUUID}=require('node:crypto');
const base='http://127.0.0.1:4180',endpoint=base+'/api/admin/campaigns/audience/preview?view=live&channel=dtc&source=sn';
const db=q=>execFileSync('/private/tmp/hommio-p0a-db',['-c',q],{encoding:'utf8'}).trim();
(async()=>{
 const browser=await chromium.launch({channel:'chrome'});try{
 const ctx=await browser.newContext();await ctx.route('**/*',r=>new URL(r.request().url()).origin===base?r.continue():r.abort());
 const p=await ctx.newPage(),login=JSON.parse(fs.readFileSync(path.join(require('./local-drill-result.json').runtime,'stack-runtime/manual-card/demo-p0a-login.json')));
 await p.goto(base+'/login');await p.locator('[type=email]').fill(login.email);await p.locator('[type=password]').fill(login.password);
 await p.locator('button[type=submit]').click();await p.waitForURL(base+'/brand/**');
 const r=await ctx.request.get(base+'/api/admin/intelligence/evidence?channel=dtc&view=opens');
 assert.equal(r.status(),200);const report=await r.json();
 const rows=[];
 // Run the existing local builder for this demo tenant only. It generates the estimate used by the original editor.
 db("select public.hommio_refresh_banner_audience_snapshot(9017,'dtc')");
 for(const period of ['Morning','Afternoon','Evening','Night']){
  const groups=[{type:'custom',id:randomUUID(),name:'Open period check',cardScope:'all',batchIds:[],filters:[[{filter:'active_time',operator:'any',values:[period]}]],exclusions:[]}];
  const live=await ctx.request.post(endpoint,{data:{groups}});if(live.status()!==200)throw Error('preview '+live.status()+' '+await live.text());const precise=await live.json();
  const estimate=await ctx.request.post(endpoint+'&mode=estimate',{data:{groups}});if(estimate.status()!==200)throw Error('estimate '+estimate.status()+' '+await estimate.text());const v=await estimate.json();
  assert.ok(Number.isInteger(precise.unique) && Number.isInteger(v.unique),JSON.stringify([precise,v]));
  const raw=Number(db("select count(*) from public.hommio_bulk_audience_cards(9017,'dtc',true) b where b.tags->'active_time' ? '"+period+"'"));
  assert.equal(precise.unique,raw);assert.equal(v.unique,raw);
  rows.push({period,oldPreview:precise.unique,oldEstimate:v.unique,oldSnapshot:v.snapshotId,verifiedDemoCards:report.periodCards[period],verifiedLiveCards:null});
 }
 fs.writeFileSync(path.join(__dirname,'p0a-open-banner-compare.json'),JSON.stringify({at:new Date().toISOString(),rows},null,2)+'\n');
 console.log(rows);
 }finally{await browser.close()}
})().catch(e=>{console.error(e.message);process.exitCode=1});
