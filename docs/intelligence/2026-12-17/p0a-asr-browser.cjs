const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {execFileSync}=require('node:child_process'),{createHash}=require('node:crypto'),{chromium}=require('playwright');
const ui='http://127.0.0.1:5173',hub='http://127.0.0.1:4180',sn='DEMO-P0A-PURPOSE-Q'+Date.now().toString(36).toUpperCase();
const api=ui+'/api/consumer/cards/'+sn+'/quikr?view=';
function fixture(name){execFileSync('/private/tmp/hommio-p0a-db',['-v','card_sn='+sn],{input:fs.readFileSync(path.join(__dirname,name))});}
(async()=>{
 fixture('p0a-purpose-set-fixture.sql');fixture('p0a-quikr-session-fixture.sql');
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'h08-voice-')),file=path.join(dir,'silence-tone.wav');
 fixture('p0a-asr-fixture.sql');
 const aiff=path.join(dir,'sample.aiff');
 execFileSync('/usr/bin/say',['-v','Samantha','-o',aiff,'Find my coupons.']);
 execFileSync('ffmpeg',['-loglevel','error','-i',aiff,'-af','adelay=500,apad=pad_dur=5','-ac','1','-ar','44100',file]);
 const b=await chromium.launch({channel:'chrome',args:['--use-fake-device-for-media-stream','--use-file-for-fake-audio-capture='+file]});
 try{
  async function localPage(origin,mic=false){const c=await b.newContext({serviceWorkers:'block',permissions:mic?['microphone']:[]});await c.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());return c.newPage();}
  const [p,brand]=await Promise.all([localPage(ui,true),localPage(hub)]);
  const creds=JSON.parse(fs.readFileSync(path.join(require('./local-drill-result.json').runtime,'stack-runtime/manual-card/demo-p0a-login.json')));
  await brand.goto(hub+'/login');await brand.locator('[type=email]').fill(creds.email);await brand.locator('[type=password]').fill(creds.password);
  await brand.locator('button[type=submit]').click();await brand.waitForURL(hub+'/brand/**');
  await p.goto(ui+'/p/'+sn+'/quikr');await p.getByText('This test card saves submitted questions',{exact:false}).waitFor();
  await p.bringToFront();
  const recorded=p.waitForResponse(r=>r.url()===api+'voice' && r.request().method()==='POST');
  await p.getByRole('button',{name:/^(Tap to speak|Speak|Start voice input)$/}).click();
  const audio=await recorded.catch(async e=>{throw new Error(e.message+'; '+(await p.locator('[role=status],[role=alert],.quikr-notice').allTextContents()).join(' '))}),result=await audio.json(),req=audio.request(),headers=req.headers();
  assert.equal(audio.status(),202);assert.equal(result.transcription,'pending');
  const turn=headers['x-quikr-original-turn'];
  const sameTurn=()=>JSON.parse(execFileSync('/private/tmp/hommio-p0a-db',['-c',
    "select coalesce(jsonb_agg(name order by name),'[]') from public.hommio_event where customer_id=9017 and sn='"+sn+"' and properties->>'turn_id'='"+turn+"'"],{encoding:'utf8'}));
  const until=Date.now()+45000;
  let events=[];
  do{await p.waitForTimeout(500);events=sameTurn();}while(!events.includes('quikr_turn_reply') && Date.now()<until);
  assert.ok(events.includes('quikr_turn_input') && events.includes('quikr_turn_reply'),JSON.stringify(events));
  console.log(JSON.stringify({card:sn,receipt:result.receiptId,turn,events}));
 }finally{await b.close();}
})().catch(e=>{console.error(e.message);process.exitCode=1;});
