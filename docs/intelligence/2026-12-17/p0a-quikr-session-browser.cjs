const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{execFileSync}=require('node:child_process');
const {chromium}=require('playwright');
const ui='http://127.0.0.1:5173',hub='http://127.0.0.1:4180',sn='DEMO-P0A-PURPOSE-Q'+Date.now().toString(36).toUpperCase();
const needs=process.argv.includes('--needs');
const base=ui+'/p/'+sn, api=ui+'/api/consumer/cards/'+sn,ops=[],states=[];
function fixture(name){execFileSync('/private/tmp/hommio-p0a-db',['-v','card_sn='+sn],{input:fs.readFileSync(path.join(__dirname,name))});}
(async()=>{
 fixture('p0a-purpose-set-fixture.sql');fixture('p0a-quikr-session-fixture.sql');
 const browser=await chromium.launch({channel:'chrome'});
 try{
  async function page(origin){const c=await browser.newContext({serviceWorkers:'block'});await c.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());return c.newPage();}
  const [a,b,brand]=await Promise.all([page(ui),page(ui),page(hub)]);
  const credentials=JSON.parse(fs.readFileSync(path.join(require('./local-drill-result.json').runtime,'stack-runtime/manual-card/demo-p0a-login.json')));
  await brand.goto(hub+'/login');await brand.locator('[type=email]').fill(credentials.email);await brand.locator('[type=password]').fill(credentials.password);
  await brand.locator('button[type=submit]').click();await brand.waitForURL(hub+'/brand/**');
  async function open(p){await p.goto(base+'/quikr');await p.getByText('This test card saves submitted questions',{exact:false}).waitFor();if(!await p.getByRole('textbox',{name:'Ask Quikr'}).isVisible())await p.getByRole('button',{name:'Type',exact:true}).click();}
  async function ask(p,actor,text){
   const field=p.getByRole('textbox',{name:'Ask Quikr'});if(!await field.isVisible())await p.getByRole('button',{name:'Type',exact:true}).click();
   await field.fill(text);
   const saved=p.waitForResponse(r=>r.url()===api+'/quikr?view=original'&&r.request().method()==='POST');
   const reply=p.waitForResponse(r=>r.url()===api+'/events'&&r.request().method()==='POST'&&r.request().postDataJSON().name==='quikr_turn_reply');
   await p.getByRole('button',{name:'Search',exact:true}).click();
   const [s,r]=await Promise.all([saved,reply]);assert.equal(s.status(),200);const sent=s.request().postDataJSON(),out=await s.json();
   assert.equal(out.state,'ready');assert.equal(r.request().postDataJSON().properties.turn_id,sent.turn);assert.ok(sent.handle);
   const replay=await p.request.post(s.url(),{data:sent});assert.deepEqual(await replay.json(),out);
   ops.push({actor,turn:sent.turn,receipt:out.receiptId,reply:r.request().postDataJSON().id});
  }
  async function check(expected,labels=[]){
   await brand.goto(hub+'/brand/analytics/card-evidence?sn='+sn+'&view=quikr');
   await brand.locator('[data-quikr-session]').first().waitFor();
   for(const label of labels)await brand.locator('[data-quikr-need]').getByText(label,{exact:true}).first().waitFor({timeout:18000});
   const rows=await brand.locator('[data-quikr-session]').allTextContents();
   const actual=rows.map(t=>t.match(/^(\d+) turns? · (Open|Ended)/)?.slice(1).join(':')).sort();
   assert.deepEqual(actual,expected.slice().sort());
   const res=await brand.request.get(hub+'/api/admin/intelligence/evidence?channel=dtc&view=quikr&cardSn='+sn);
   assert.equal(res.status(),200);const data=await res.json();assert.equal(data.unit,'session');states.push(data);
  }
  if(needs){
   await open(a);await ask(a,'A','I want to buy the vanilla oat bites again.');await check(['1:Open'],['Wants to buy again']);
   execFileSync(process.execPath,[path.join(__dirname,'p0a-card-evidence-browser.cjs'),'--quikr-need'],{env:{...process.env,HOMMIO_MEASURE_CARD:sn},timeout:45000});
   await open(b);await ask(b,'B','How should I prepare the vanilla oat bites?');await check(['1:Open','1:Open'],['Needs usage guidance','Wants to buy again']);
   await ask(a,'A','I no longer want to reorder it.');await check(['2:Open','1:Open'],['Request closed','Needs usage guidance']);
   await ask(b,'B','My question is resolved.');await check(['2:Open','2:Open'],['Request closed']);
   let report=states.at(-1);
   for(let n=0;n<7 && !report.sessions.every(s=>s.needState==='retracted');n++){
    await new Promise(done=>setTimeout(done,1000));
    report=await (await brand.request.get(hub+'/api/admin/intelligence/evidence?channel=dtc&view=quikr&cardSn='+sn)).json();
   }
   assert.ok(report.sessions.every(s=>s.need===null && s.needState==='retracted'));states.push(report);
   await ask(a,'A','Do you have vanilla flavor?');await check(['3:Open','2:Open'],['Current need unknown','Request closed']);
   await a.goto(base+'/shopping');await check(['3:Ended','2:Open'],['Conversation ended','Request closed']);
  }else{
  await open(a);await ask(a,'A','I want to buy the vanilla oat bites again.');await ask(a,'A','Do you have vanilla flavor?');
  await open(b);await ask(b,'B','How should I prepare the vanilla overnight oats?');await check(['2:Open','1:Open']);
  const closed=a.waitForResponse(r=>r.url()===api+'/quikr?view=conversation'&&r.request().method()==='POST'&&r.request().postDataJSON().step==='close').catch(()=>null);
  await a.goto(base+'/shopping');await Promise.race([closed,new Promise(ok=>setTimeout(ok,1000))]);await check(['2:Ended','1:Open']);
  await open(a);await ask(a,'A-new','How do I prepare one serving?');await check(['2:Ended','1:Open','1:Open']);
  }
  const result={at:new Date().toISOString(),sn,ops,states};
  fs.writeFileSync(path.join(__dirname,needs?'p0a-quikr-needs-browser.json':'p0a-quikr-session-browser.json'),JSON.stringify(result,null,2)+'\n');console.log(sn,states.map(s=>s.sessions.map(x=>[x.state,x.turnCount])));
 }finally{await browser.close();}
})().catch(e=>{console.error(sn,e.message);process.exitCode=1;});
