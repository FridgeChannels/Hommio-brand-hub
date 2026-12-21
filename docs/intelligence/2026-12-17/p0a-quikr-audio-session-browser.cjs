const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {execFileSync}=require('node:child_process'),{createHash}=require('node:crypto'),{chromium}=require('playwright');
const ui='http://127.0.0.1:5173',hub='http://127.0.0.1:4180',sn='DEMO-P0A-PURPOSE-Q'+Date.now().toString(36).toUpperCase();
const api=ui+'/api/consumer/cards/'+sn+'/quikr?view=';
function fixture(name){execFileSync('/private/tmp/hommio-p0a-db',['-v','card_sn='+sn],{input:fs.readFileSync(path.join(__dirname,name))});}
(async()=>{
 fixture('p0a-purpose-set-fixture.sql');fixture('p0a-quikr-session-fixture.sql');
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'h08-voice-')),file=path.join(dir,'silence-tone.wav');
 const rate=44100,size=rate*4*2,data=Buffer.alloc(44+size);
 data.write('RIFF');data.writeUInt32LE(size+36,4);data.write('WAVEfmt ',8);data.writeUInt32LE(16,16);
 data.writeUInt16LE(1,20);data.writeUInt16LE(1,22);data.writeUInt32LE(rate,24);data.writeUInt32LE(rate*2,28);
 data.writeUInt16LE(2,32);data.writeUInt16LE(16,34);data.write('data',36);data.writeUInt32LE(size,40);
 for(let i=rate/2;i<rate*1.5;i++)data.writeInt16LE(Math.round(10000*Math.sin(i*2*Math.PI*440/rate)),44+2*i);
 fs.writeFileSync(file,data);
 const b=await chromium.launch({channel:'chrome',args:['--use-fake-device-for-media-stream','--use-file-for-fake-audio-capture='+file]});
 try{
  async function localPage(origin,mic=false){const c=await b.newContext({serviceWorkers:'block',permissions:mic?['microphone']:[]});await c.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());return c.newPage();}
  const [p,brand]=await Promise.all([localPage(ui,true),localPage(hub)]);
  const creds=JSON.parse(fs.readFileSync(path.join(require('./local-drill-result.json').runtime,'stack-runtime/manual-card/demo-p0a-login.json')));
  await brand.goto(hub+'/login');await brand.locator('[type=email]').fill(creds.email);await brand.locator('[type=password]').fill(creds.password);
  await brand.locator('button[type=submit]').click();await brand.waitForURL(hub+'/brand/**');
  await p.goto(ui+'/p/'+sn+'/quikr');await p.getByText('This test card saves submitted questions',{exact:false}).waitFor();
  await p.getByRole('button',{name:'Type',exact:true}).click();await p.getByRole('textbox',{name:'Ask Quikr'}).fill('I want to buy the vanilla oat bites again.');
  const typed=p.waitForResponse(r=>r.url()===api+'original'&&r.request().method()==='POST');
  await p.getByRole('button',{name:'Search',exact:true}).click();const text=await typed,textReceipt=(await text.json()).receiptId;
  await brand.goto(hub+'/brand/analytics/card-evidence?sn='+sn+'&view=quikr');await brand.getByText('Wants to buy again',{exact:true}).waitFor();
  await p.bringToFront();
  const recorded=p.waitForResponse(r=>r.url()===api+'voice' && r.request().method()==='POST');
  await p.getByRole('button',{name:/^(Speak|Start voice input)$/}).click();
  const audio=await recorded.catch(async e=>{throw new Error(e.message+'; '+(await p.locator('[role=status],[role=alert],.quikr-notice').allTextContents()).join(' '))}),result=await audio.json(),req=audio.request(),headers=req.headers();
  assert.equal(audio.status(),202);assert.equal(result.transcription,'unavailable');
  assert.ok(headers['x-quikr-conversation'],'recording has no conversation context');
  assert.equal(headers['x-quikr-conversation'],text.request().postDataJSON().handle);
  await brand.reload();await brand.getByText('Current need unknown',{exact:true}).waitFor();
  const ses=(await (await brand.request.get(hub+'/api/admin/intelligence/evidence?channel=dtc&view=quikr&cardSn='+sn)).json()).sessions;
  assert.equal(ses.length,1);assert.equal(ses[0].turnCount,2);assert.equal(ses[0].need,null);assert.equal(ses[0].lastConfirmedInput,'audio');assert.equal(ses[0].transcriptionState,'unavailable');
  const bytes=req.postDataBuffer(),turn=headers['x-quikr-original-turn'];
  const retryHeaders={'content-type':headers['content-type'],'x-quikr-original-turn':turn,'x-quikr-recording':'1','x-quikr-conversation':headers['x-quikr-conversation']};
  const retry=await p.request.post(api+'voice',{data:bytes,headers:retryHeaders});
  assert.equal(retry.status(),202);assert.equal((await retry.json()).receiptId,result.receiptId);
  delete retryHeaders['x-quikr-conversation'];
  assert.equal((await p.request.post(api+'voice',{data:bytes,headers:retryHeaders})).status(),403);
  const query="select jsonb_build_object('uses',(select jsonb_agg(purpose order by purpose) from hi.receipt_use where receipt_id=r.id),'session',r.session_id,'digest',encode(u.digest,'hex'),'bytes',u.byte_count,'stored',exists(select from storage.objects o where o.name=u.object_key and o.version=u.object_version and o.bucket_id='quikr-originals-local'),'event',ev.id,'interpretations',(select count(*) from hi.interpretation where receipt_id=r.id)) from hi.receipt r join hi.utterance_source u on u.receipt_id=r.id join public.hommio_event ev on ev.id=r.id and ev.name='quikr_voice_submitted' where r.customer_id=9017 and r.id=:'receipt' and u.state='ready' and ev.properties->>'turn_id'=:'turn';";
  const audit=JSON.parse(execFileSync('/private/tmp/hommio-p0a-db',['-v','receipt='+result.receiptId,'-v','turn='+turn],{input:query,encoding:'utf8'}));
  assert.equal(audit.digest,createHash('sha256').update(bytes).digest('hex'));assert.equal(audit.bytes,bytes.length);
  assert.ok(audit.stored);assert.equal(audit.session,ses[0].sessionRef);assert.deepEqual(audit.uses,['analysis','archive']);assert.equal(audit.interpretations,0);
  fs.writeFileSync(path.join(__dirname,'p0a-quikr-audio-session.json'),JSON.stringify({sn,textReceipt,turn,receipt:result.receiptId,audit,brand:ses[0],transcription:result.transcription},null,2)+'\n');
  console.log(sn,'audio and text in one session',bytes.length);
 }finally{await b.close();fs.unlinkSync(file);fs.rmdirSync(dir);}
})().catch(e=>{console.error(sn,e.message);process.exitCode=1;});
