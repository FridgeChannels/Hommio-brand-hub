// Run against the retained local demo stack. No external traffic or human microphone.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {createHash}=require('node:crypto');
const {execFileSync}=require('node:child_process');
const {chromium}=require('playwright');
const origin='http://127.0.0.1:5173';
const root=origin+'/api/consumer/cards/DEMO-P0A-QA/quikr?view=';
const sql=q=>execFileSync('/private/tmp/hommio-p0a-db',['-c',q],{encoding:'utf8'}).trim();
const sha=data=>createHash('sha256').update(data).digest('hex');
const delay=ms=>new Promise(done=>setTimeout(done,ms));

async function main(){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'quikr-tone-'));
  const file=path.join(dir,'tone.wav');
  // A short tone surrounded by silence exercises the real pause detector and MediaRecorder.
  const rate=44100, size=rate*4*2, data=Buffer.alloc(44+size);
  data.write('RIFF');data.writeUInt32LE(size+36,4);data.write('WAVEfmt ',8);data.writeUInt32LE(16,16);
  data.writeUInt16LE(1,20);data.writeUInt16LE(1,22);data.writeUInt32LE(rate,24);data.writeUInt32LE(rate*2,28);
  data.writeUInt16LE(2,32);data.writeUInt16LE(16,34);data.write('data',36);data.writeUInt32LE(size,40);
  for(let i=rate/2;i<rate*1.5;i++)data.writeInt16LE(Math.round(10000*Math.sin(i*2*Math.PI*440/rate)),44+2*i);
  fs.writeFileSync(file,data);
  const browser=await chromium.launch({channel:'chrome',args:['--use-fake-device-for-media-stream','--use-file-for-fake-audio-capture='+file]});
  try{
    const ctx=await browser.newContext({permissions:['microphone'],serviceWorkers:'block'});
    await ctx.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
    const page=await ctx.newPage();page.setDefaultTimeout(9000);
    const posts=[];
    page.on('request',r=>{if(r.method()==='POST' && r.url()===root+'voice')posts.push(r);});
    await page.goto(origin+'/p/DEMO-P0A-QA/quikr');
    await page.getByText('This test card saves submitted questions', {exact:false}).waitFor();
    const speak=page.getByRole('button',{name:/^(Speak|Start voice input)$/});
    await speak.click();
    await page.getByRole('button',{name:'End voice conversation'}).click();
    await delay(1500);assert.equal(posts.length,0);
    await page.getByRole('button',{name:'Type',exact:true}).click();
    const words='  find my coupons  ';
    await page.getByRole('textbox',{name:'Ask Quikr'}).fill(words);
    const textDone=page.waitForResponse(r=>r.request().method()==='POST' && r.url()===root+'original');
    await page.getByRole('button',{name:'Search',exact:true}).click();
    const textReply=await textDone;assert.equal(textReply.status(),200);
    const textReceipt=(await textReply.json()).receiptId;
    const turn=textReply.request().postDataJSON().turn;
    assert.equal(textReply.request().postDataJSON().text,words);
    const again=await ctx.request.post(root+'original',{data:{text:words,turn}});
    assert.equal((await again.json()).receiptId,textReceipt);
    assert.equal((await ctx.request.post(root+'original',{data:{text:'a changed question',turn}})).status(),409);
    await page.goto(origin+'/p/DEMO-P0A-QA/quikr');
    await page.getByText('This test card saves submitted questions',{exact:false}).waitFor();
    const audioDone=page.waitForResponse(r=>r.request().method()==='POST' && r.url()===root+'voice');
    await speak.click();
    const audioReply=await audioDone;
    assert.equal(audioReply.status(),202);
    const response=await audioReply.json();assert.equal(response.state,'ready');
    await page.getByText('Your recording was saved.',{exact:false}).first().waitFor();
    const req=audioReply.request(), bytes=req.postDataBuffer(), audioTurn=req.headers()['x-quikr-original-turn'];
    assert.ok(bytes.length>0);
    const same=await ctx.request.post(root+'voice',{data:bytes,headers:{'content-type':req.headers()['content-type'],'x-quikr-recording':'1','x-quikr-original-turn':audioTurn}});
    assert.equal((await same.json()).receiptId,response.receiptId);
    for(const id of [textReceipt,response.receiptId,turn,audioTurn])assert.match(id,/^[a-f0-9-]{36}$/);
    const check=sql(`select count(*) from hi.utterance_source a join hi.receipt r on a.receipt_id=r.id and r.customer_id=a.customer_id
      join hi.subject s on r.primary_subject=s.id where s.sn='DEMO-P0A-QA' and r.environment='demo' and s.kind='card' and a.state='ready' and
      ((r.id='${textReceipt}' and r.origin_action_ref='${turn}' and encode(a.digest,'hex')='${sha(words)}') or
       (r.id='${response.receiptId}' and r.origin_action_ref='${audioTurn}' and encode(a.digest,'hex')='${sha(bytes)}' and a.byte_count=${bytes.length}
       and exists(select from storage.objects o join storage.buckets b on b.id=o.bucket_id where b.id='quikr-originals-local' and not b.public
       and o.name=a.object_key and o.version=a.object_version)))`);
    assert.equal(check,'2');
    const objectKey=sql(`select object_key from hi.utterance_source where customer_id=9017 and receipt_id='${response.receiptId}'`);
    const localKeys=JSON.parse(fs.readFileSync('/private/tmp/hommio-hi-pg17.ZlBOiyin/stack-runtime/manual-card/local-keys.json','utf8'));
    const anonymous=await ctx.request.get('http://127.0.0.1:58531/storage/v1/object/authenticated/quikr-originals-local/'+objectKey,
      {headers:{apikey:localKeys.ANON_KEY,Authorization:'Bearer '+localKeys.ANON_KEY}});
    assert.ok([400,401,403,404].includes(anonymous.status()),'anonymous client cannot download original bytes');
    const control=await ctx.request.get(root.replace('DEMO-P0A-QA','DEMO-P0A-TRY')+'original');
    assert.equal((await control.json()).enabled,false);
    const voiceEvents=sql(`select count(*) from public.hommio_event where customer_id=9017 and sn='DEMO-P0A-QA'
      and name='quikr_voice_submitted' and id='${response.receiptId}' and properties->>'turn_id'='${audioTurn}'
      and not(properties ?| array['text','query','object_key','digest','transcript'])`);
    assert.equal(voiceEvents,'1','a saved voice submission is observable without a transcript');
    const event=sql(`select count(*) from public.hommio_event where customer_id=9017 and name='quikr_turn_input' and properties->>'turn_id'='${turn}'`);
    assert.equal(event,'1');
    const result={checkedAt:new Date().toISOString(),card:'DEMO-P0A-QA',typed:{turn,receipt:textReceipt,byteCount:Buffer.byteLength(words),digest:sha(words),inputEvents:Number(event)},
      audio:{turn:audioTurn,receipt:response.receiptId,byteCount:bytes.length,digest:sha(bytes),http:audioReply.status(),submittedEvents:Number(voiceEvents),transcription:response.transcription},
      cancelPosts:0,originalsMatched:Number(check),sameReceiptOnRetry:true,changedTextHTTP:409,anonymousDownloadHTTP:anonymous.status(),trialCardArchiveEnabled:false};
    fs.writeFileSync(path.join(__dirname,'p0a-quikr-original-result.json'),JSON.stringify(result,null,2)+'\n');
    console.log(JSON.stringify(result));
  }finally{await browser.close();fs.unlinkSync(file);fs.rmdirSync(dir);}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
