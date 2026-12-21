const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {chromium}=require('playwright'),{execFileSync}=require('node:child_process');
const db=sql=>execFileSync('/private/tmp/hommio-p0a-db',['-c',sql],{encoding:'utf8'}).trim();
const history=()=>JSON.parse(db(`select coalesce(jsonb_agg(jsonb_build_object('id',v.id,'corrects',v.corrects,'observed',v.observed_at,
 'available',v.available_at,'value',v.value_json,'map',m.id,'withdrawal',m.withdrawn_at,'reviewer',m.reviewed_by,'withdrawnBy',m.withdrawn_by)
 order by v.available_at),'[]') from hi.survey_proof p join hi.evidence v on v.id=p.evidence_id join hi.question_map m on m.id=p.map_id
 where p.response_id='c49d8e88-3224-44a8-85b2-f3afa7d27b7a' and p.customer_id=9017 and p.channel='dtc'`));
(async()=>{
 const start=Date.now();let rows=history();
 while(rows.length<2&&Date.now()-start<45000){await new Promise(done=>setTimeout(done,1000));rows=history();}
 assert.equal(rows.length,2);assert.equal(rows[0].value,'vanilla');assert.equal(rows[1].value,'vanilla_flavor');assert.equal(rows[1].corrects,rows[0].id);
 const browser=await chromium.launch({channel:'chrome'}),hub='http://127.0.0.1:4180',card='DEMO-P0A-DECLARED';
 const api=hub+'/api/admin/intelligence/evidence?',base={channel:'dtc',view:'survey',cardSn:card};
 try{
  async function login(file){
   const ctx=await browser.newContext({serviceWorkers:'block'});await ctx.route('**/*',r=>new URL(r.request().url()).origin===hub?r.continue():r.abort());
   const p=await ctx.newPage(),cred=JSON.parse(fs.readFileSync(path.join(require('./local-drill-result.json').runtime,'stack-runtime/manual-card',file)));
   await p.goto(hub+'/login');await p.locator('[type=email]').fill(cred.email);await p.locator('[type=password]').fill(cred.password);await p.locator('button[type=submit]').click();await p.waitForURL(hub+'/brand/**');return {p,ctx};
  }
  const {p,ctx}=await login('demo-p0a-login.json');
  const checks=[];
  for(const [label,when,expected] of [['at answer',rows[0].observed,null],['first publication',rows[0].available,'vanilla'],
    ['mapping withdrawn',rows[0].withdrawal,null],['corrected publication',rows[1].available,'vanilla_flavor'],['now',null,'vanilla_flavor']]){
   const params=when?{...base,asOf:when}:base;
   const resp=await ctx.request.get(api+new URLSearchParams(params));assert.equal(resp.status(),200,label);
   const body=await resp.json();assert.equal(body.coverage,expected?'observed':'unknown',label);assert.equal(body.statements.length,expected?1:0);
   if(expected)assert.equal(body.statements[0].value,expected,label);
   await p.goto(hub+'/brand/analytics/card-evidence?'+new URLSearchParams({sn:card,view:'survey',...(when?{asOf:when}:{})}));
   await (expected?p.getByText(expected,{exact:true}):p.getByText('No verified survey answers available for this card.',{exact:true})).waitFor({timeout:3500});
   checks.push({label,coverage:body.coverage,value:expected});
  }
  const old=await ctx.request.get(api+new URLSearchParams({...base,cardSn:'DEMO-P0A-SURVEY'}));assert.equal((await old.json()).coverage,'unknown');
  const other=await login('test-brand-login.json');const cross=await other.ctx.request.get(api+new URLSearchParams(base));assert.equal(cross.status(),404);
  const guest=await browser.newContext();const denied=await guest.request.get(api+new URLSearchParams(base));assert.equal(denied.status(),401);
  const result={at:new Date().toISOString(),card,rows,checks,otherBrand:cross.status(),signedOut:denied.status(),oldWithoutConsent:'unknown'};
  fs.writeFileSync(path.join(__dirname,'p0a-survey-history-result.json'),JSON.stringify(result,null,2)+'\n');console.log(checks);
 } finally {await browser.close();}
})().catch(e=>{console.error(e.message);process.exitCode=1});
