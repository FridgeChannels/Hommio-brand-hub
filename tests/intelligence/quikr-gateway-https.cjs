// Local HTTPS release check. Nothing is sent to Shopify, an external model or a production card.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const { createHash } = require('node:crypto');
const { spawn, execFileSync } = require('node:child_process');
const { chromium } = require('playwright');
const repo = path.resolve(__dirname, '../..');
const scenario = path.join(repo, 'docs/intelligence/2026-12-17');
const rule = path.join(repo, 'deploy/caddy/quikr-endpoints.caddy');
const cardsRule = path.join(repo, 'deploy/caddy/registered-cards.caddy');
const db = '/private/tmp/hommio-p0a-db';
const sn = 'DEMO-P0A-PURPOSE-Q'+Date.now().toString(36).toUpperCase();
const originPort = async () => {
  const s=net.createServer();
  await new Promise(r=>s.listen(0,'127.0.0.1',r));
  const port=s.address().port;await new Promise(r=>s.close(r));return port;
};
async function main(){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'quikr-gateway-')), children=[];
  let browser;
  function child(cmd,args,env){const c=spawn(cmd,args,{env,stdio:'ignore'});children.push(c);return c;}
  try{
    const gateway=await originPort(), intent=await originPort(), origin='https://127.0.0.1:'+gateway;
    const cert=path.join(dir,'cert.pem'), key=path.join(dir,'key.pem');
    execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=127.0.0.1','-keyout',key,'-out',cert],{stdio:'ignore'});
    const pub=execFileSync('openssl',['x509','-in',cert,'-pubkey','-noout']);
    const pin=createHash('sha256').update(execFileSync('openssl',['pkey','-pubin','-outform','der'],{input:pub})).digest('base64');
    const config=path.join(dir,'Caddyfile');
    const routing=fs.existsSync(rule)?'import "'+rule+'" 127.0.0.1:'+intent:'';
    const cardsRoute=fs.existsSync(cardsRule)?'import "'+cardsRule+'" 127.0.0.1:4180':'';
    fs.writeFileSync(config,'{\nadmin off\nauto_https disable_redirects\n}\n'+origin+' {\nbind 127.0.0.1\ntls "'+cert+'" "'+key+'"\nroute {\n'+routing+'\n'+cardsRoute+'\n@legacyCardVoice {\npath /api/consumer/cards/*/quikr\nquery view=voice\n}\nrespond @legacyCardVoice 204\nreverse_proxy /api/consumer/cards/* 127.0.0.1:4180\nrespond /api/* 404\nreverse_proxy 127.0.0.1:5173\n}\n}\n');
    child(process.execPath,[path.join(repo,'../HommioUserExperience/server/quikr-intent-service.mjs')],{PATH:process.env.PATH,OPENROUTER_API_KEY:'local-test-no-provider-call',QUIKR_INTENT_PORT:String(intent),QUIKR_SITE_ORIGIN:origin,QUIKR_CARD_API_ORIGIN:'http://127.0.0.1:4180'});
    child(process.env.CADDY_BIN||'caddy',['run','--config',config],{PATH:process.env.PATH,HOME:dir,XDG_CONFIG_HOME:dir,XDG_DATA_HOME:dir});
    async function status(url){
      return execFileSync('curl',['-ksS','--max-time','3','-o','/dev/null','-w','%{http_code}',origin+url],{encoding:'utf8',stdio:['ignore','pipe','ignore']});
    }
    let ready=false;
    for(let i=0;i<50;i++){try{await status('/api/');ready=true;break}catch{await new Promise(r=>setTimeout(r,100));}}
    assert.ok(ready,'HTTPS test gateway did not start');
    assert.equal(await status('/api/consumer/quikr/intent'),'405','intent path');
    assert.equal(await status('/api/consumer/quikr/voice'),'200','legacy voice capability');
    assert.equal(await status('/api/consumer/quikr/intent/other'),'404');
    // A body-free synthetic request distinguishes the common registered card route from the legacy test upstream.
    const cardPath='/api/consumer/cards/'+sn+'/quikr?view=voice';
    assert.equal(await status(cardPath),'404');
    function marked(path){
      return execFileSync('curl',['-ksS','-X','POST','-o','/dev/null','-w','%{http_code}',
        '-H','X-Quikr-Recording: 1','-H','X-Quikr-Original-Turn: 00000000-0000-4000-8000-000000000123',origin+path],{encoding:'utf8'});
    }
    assert.equal(marked(cardPath.replace(sn,'OTHER-QA-CARD')),'404');
    for(const file of ['p0a-purpose-set-fixture.sql','p0a-quikr-session-fixture.sql','p0a-asr-fixture.sql']){
      execFileSync(db,['-v','card_sn='+sn],{input:fs.readFileSync(path.join(scenario,file))});
    }
    assert.equal(marked(cardPath),'415','marked registered request reaches card handler');
    const aiff=path.join(dir,'speech.aiff'),wav=path.join(dir,'speech.wav');
    execFileSync('/usr/bin/say',['-v','Samantha','-o',aiff,'Find my coupons.']);
    execFileSync('ffmpeg',['-loglevel','error','-i',aiff,'-af','adelay=500,apad=pad_dur=5','-ac','1','-ar','44100',wav]);
    browser=await chromium.launch({channel:'chrome',args:['--ignore-certificate-errors-spki-list='+pin,'--use-fake-device-for-media-stream','--use-file-for-fake-audio-capture='+wav]});
    const ctx=await browser.newContext({permissions:['microphone'],serviceWorkers:'block'});
    await ctx.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
    const p=await ctx.newPage();p.setDefaultTimeout(12000);
    const api=origin+'/api/consumer/cards/'+sn+'/quikr?view=';
    await p.goto(origin+'/p/'+sn+'/quikr');
    assert.equal(await p.evaluate(()=>window.isSecureContext),true);
    const contract=await p.evaluate(async()=>{
      const res=await fetch('/api/consumer/quikr/intent',{method:'POST',headers:{'content-type':'application/json','x-quikr-intent':'1'},body:JSON.stringify({text:'有没有香草口味？'})});
      const voice=await fetch('/api/consumer/quikr/voice');
      return [res.status,(await res.json()).intent,(await voice.json()).enabled];
    });
    assert.deepEqual(contract,[200,null,false]);
    await p.getByText('This test card saves submitted questions',{exact:false}).waitFor();
    const pending=p.waitForResponse(r=>r.url()===api+'voice'&&r.request().method()==='POST',{timeout:45000});
    await p.getByRole('button',{name:/^(Tap to speak|Speak|Start voice input)$/}).click();
    const res=await pending, receipt=await res.json(), uploaded=res.request().postDataBuffer();
    assert.equal(res.status(),202);assert.equal(receipt.state,'ready');assert.ok(uploaded?.length);
    assert.match(receipt.receiptId,/^[0-9a-f-]{36}$/);
    const query="select json_build_object('key',a.object_key,'bytes',a.byte_count,'digest',encode(a.digest,'hex'),'state',a.state) from hi.utterance_source a join hi.receipt r on (r.customer_id,r.channel,r.scope_id,r.id)=(a.customer_id,a.channel,a.scope_id,a.receipt_id) where a.receipt_id='"+receipt.receiptId+"' and r.customer_id=9017 and r.environment='demo' and a.kind='audio'";
    const row=JSON.parse(execFileSync(db,['-c',query],{encoding:'utf8'}));
    const read="(async()=>{const r=await fetch('http://127.0.0.1:5000/object/authenticated/quikr-originals-local/'+process.argv[1],{headers:{Authorization:'Bearer '+process.env.SERVICE_KEY}});if(!r.ok)throw Error(String(r.status));process.stdout.write(Buffer.from(await r.arrayBuffer()))})()";
    const original=execFileSync('docker',['--host','unix://'+os.homedir()+'/.colima/h02t/docker.sock','exec','supabase_storage_h02t-handson','node','-e',read,row.key]);
    assert.deepEqual(original,uploaded);assert.equal(row.bytes,original.length);assert.equal(row.state,'ready');assert.equal(row.digest,createHash('sha256').update(original).digest('hex'));
    const pilot=JSON.parse(execFileSync('python3',[path.join(__dirname,'first-store-storage-bytes.py')],{input:original,timeout:45000}));
    console.log(JSON.stringify({pilot,https:true,intentGet:405,voiceGet:200,other:404,card:sn,receipt:receipt.receiptId,bytes:row.bytes,byteMatch:true}));
  }finally{await browser?.close();for(const c of children)c.kill();fs.rmSync(dir,{recursive:true,force:true});}
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
