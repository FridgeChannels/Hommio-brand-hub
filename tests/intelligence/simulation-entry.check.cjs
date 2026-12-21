const test = require('node:test');
const assert = require('node:assert/strict');
test('New York local and explicit instants agree, including the two autumn instants', async () => {
  const { easternInstant } = await import('../../deploy/simulation/time.mjs');
  assert.equal(easternInstant('2026-03-15 08:30:00'), '2026-03-15T12:30:00.000Z');
  assert.equal(easternInstant('2026-03-15T08:30:00-04:00'), '2026-03-15T12:30:00.000Z');
  assert.equal(easternInstant('2026-11-01T01:30:00-04:00'), '2026-11-01T05:30:00.000Z');
  assert.equal(easternInstant('2026-11-01T01:30:00-05:00'), '2026-11-01T06:30:00.000Z');
  for (const value of ['2026-11-01T01:30:00','2026-03-08T02:30:00','2026-03-15T08:30:00-05:00','2026-02-30T14:00:00']) assert.throws(() => easternInstant(value));
});

test('signed-in simulation can capture the first action despite a slow capability lookup; all posts still hit gateway',async()=>{
 const vm=require('node:vm');
 const code=require('node:fs').readFileSync('deploy/simulation/shared-browser.js','utf8');
 const visit={sn:'TEST',visit:'session-1',device_id:'test-device',token:'credential',clientStart:500,observation:{enabled:true,browserScope:'simulation'}};
 const origin='https://tapnext.hommio.ai',sent=[];
 const storage={getItem:()=>JSON.stringify(visit)};
 const window={localStorage:storage,sessionStorage:storage,addEventListener(){},fetch:async(url,options)=>{
  sent.push({url,options});return new Response('{}',{status:503});
 }};
 const location={origin,pathname:'/sim/app/p/TEST'};
 const document={addEventListener(){},currentScript:{dataset:{}}};
 vm.runInNewContext(code,{window,document,location,Headers,Request,Response,URL,performance:{timeOrigin:0,now:()=>600}});
 const path=origin+'/api/consumer/cards/TEST/observation';
 assert.deepEqual(await (await window.fetch(path)).json(),visit.observation);
 assert.equal(sent.length,0);
 assert.equal((await window.fetch(path,{method:'POST',body:'{}'})).status,503);
 assert.equal(sent[0].url,'/sim/api/consumer/cards/TEST/observation');
 assert.equal(sent[0].options.headers.get('x-sim-visit'),visit.token);
 assert.equal(sent[0].options.credentials,'omit');
 assert.equal((await window.fetch(origin+'/api/consumer/cards/OTHER/observation')).status,403);
});
