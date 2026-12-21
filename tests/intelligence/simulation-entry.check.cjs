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

test('only the Hommio test-store cart and product fallback can leave the simulator',()=>{
 const vm=require('node:vm');
 const code=require('node:fs').readFileSync('deploy/simulation/shared-browser.js','utf8');
 const visit={sn:'TEST',device_id:'qa',token:'session'};
 const storage={getItem:()=>JSON.stringify(visit)};
 const opened=[],handlers={};
 const window={localStorage:storage,sessionStorage:storage,addEventListener(){},fetch(){},open:(...args)=>opened.push(args)};
 const location={origin:'https://tapnext.hommio.ai',pathname:'/sim/app/p/TEST'};
 const document={addEventListener:(name,handler)=>{handlers[name]=handler},currentScript:{dataset:{}}};
 vm.runInNewContext(code,{window,document,location,URL});
 const destination='https://shop.hommio.ai/cart/123:1,456:2?utm_source=magnet&discount=TEST';
 const click=(href,linkClass='cart-checkout')=>{
  let blocked=false;
  const target={href,matches:selector=>selector.startsWith('a.'+linkClass+'['),closest:()=>target};
  handlers.click({target,preventDefault(){blocked=true},stopImmediatePropagation(){}});
  return !blocked;
 };
 assert.equal(click(destination),true);
 assert.equal(click(destination,'other'),false);
 const product='https://shop.hommio.ai/products/citrus-orbit?utm_source=hommio';
 assert.equal(click(product,'store-buy'),true);
 assert.equal(click(product),false);
 assert.equal(click(product+'&return_to=other','store-buy'),false);
 assert.equal(click('https://other.example/products/example','store-buy'),false);
 window.open(destination,'_blank','noopener,noreferrer');
 assert.deepEqual(opened,[[destination,'_blank','noopener,noreferrer']]);
 for(const url of ['https://other.example/cart/123:1','https://shop.hommio.ai/account',
   'https://shop.hommio.ai/cart/123:1?return_to=https://example.com','https://shop.hommio.ai/cart/123:0',
   'https://shop.hommio.ai.example/cart/123:1','http://shop.hommio.ai/cart/123:1',
   'https://user@shop.hommio.ai/cart/123:1','https://shop.hommio.ai/cart/123:1#other']){
  assert.equal(click(url),false);
  window.open(url,'_blank','noopener,noreferrer');
 }
 assert.equal(opened.length,1);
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

test('Quikr and card login use the active simulation transport, unrelated URLs stay blocked',async()=>{
 const vm=require('node:vm'),origin='https://tapnext.hommio.ai',sn='VOL-O156-B02-02AE4F2562D1E88D003BC6C75FA9E9DA'
 const storage={getItem:()=>JSON.stringify({sn,token:'qa',visit:'test',device_id:'A',clientStart:100})}
 const calls=[],handlers={},location={origin,pathname:'/sim/app/p/'+sn+'/quikr',href:origin+'/sim/app/p/'+sn+'/quikr',assign:u=>calls.push({navigate:u})}
 const window={localStorage:storage,sessionStorage:storage,addEventListener(){},fetch:async(url,options)=>{
   calls.push({url,options});return Response.json({authorize:'https://shopify.com/authentication/test'})}}
 const document={currentScript:{dataset:{}},addEventListener:(k,f)=>handlers[k]=f}
 vm.runInNewContext(require('node:fs').readFileSync('deploy/simulation/shared-browser.js','utf8'),{window,document,location,Headers,Request,Response,URL,performance:{timeOrigin:0,now:()=>115}})
 const opt={method:'POST',body:'{"text":"I need help"}',headers:{'content-type':'application/json','x-quikr-intent':'1'}}
 assert.equal((await window.fetch(origin+'/api/consumer/quikr/intent',opt)).status,200)
 assert.equal(calls[0].url,'/sim/api/consumer/cards/'+sn+'/quikr/intent')
 assert.equal(calls[0].options.headers.get('x-sim-visit'),'qa')
 assert.equal((await window.fetch(origin+'/api/consumer/cards/OTHER/me')).status,403)
 await window.fetch(origin+'/api/consumer/cards/'+sn+'/me')
 assert.equal(calls[1].options.credentials,'same-origin')
 await handlers.click({target:{closest:()=>({href:origin+'/api/consumer/cards/'+sn+'/connect',matches:()=>false})},preventDefault(){},stopImmediatePropagation(){}})
 assert.equal(calls[2].url,'/sim/api/consumer/cards/'+sn+'/connect')
 assert.equal(calls[3].navigate,'https://shopify.com/authentication/test')
})
