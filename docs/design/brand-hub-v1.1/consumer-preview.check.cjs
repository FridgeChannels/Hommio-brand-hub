const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const http = require('node:http');
const path = require('node:path');
const { chromium } = require('playwright');

const consumer = 'http://192.168.8.192:5173';
const draft = {name:'Test roaster',primaryColor:'#2a4147',secondaryColor:'#dfc5b0'};
const host = '<!doctype html><style>iframe{min-height:740px;max-width:390px}</style><script>window.Hub={h:s=>s,toast:()=>{}};window.states=[];document.addEventListener("consumer-preview-state",e=>states.push(e.detail.status))</script><script src="/consumer-preview.js"></script><main></main>';
async function palette(page,primary,secondary){
  const frame=page.frames().find(f=>f.url().startsWith(consumer+'/'));
  assert.ok(frame,'The embedded document must be served by the consumer development project.');
  await frame.waitForFunction(([p,s])=>{
    const badge=document.querySelector('.rec-box-size'),strip=document.querySelector('.win-coupons'),nav=document.querySelector('.bottom-nav-item[aria-current=page]');
    return badge && strip && nav && getComputedStyle(badge).backgroundColor===p && getComputedStyle(nav).backgroundColor===p && getComputedStyle(strip).backgroundImage.includes(s);
  },[primary,secondary],{timeout:5000});
  return frame;
}
test('live Vite home supports independent drafts, real navigation, iframe reload and recovery', {timeout:45000}, async () => {
  const bridge=await fs.readFile(path.join(__dirname,'consumer-preview.js'),'utf8');
  const mock=http.createServer((req,res)=>req.url==='/consumer-preview.js'
    ?res.writeHead(200,{'Content-Type':'text/javascript'}).end(bridge)
    :res.writeHead(200,{'Content-Type':'text/html'}).end(host));
  await new Promise(resolve=>mock.listen(0,'127.0.0.1',resolve));
  let browser;
  try {
    browser=await chromium.launch();
    const page=await browser.newPage({viewport:{width:1100,height:900}});
    const modules=[],sockets=[];
    page.on('request',r=>modules.push(r.url()));
    page.on('websocket',s=>{s.on('framereceived',m=>sockets.push(String(m.payload)))});
    await page.goto('http://127.0.0.1:'+mock.address().port+'/');
    await page.evaluate(d=>{document.querySelector('main').innerHTML=Hub.consumerFrame(d)},draft);
    assert.equal(await page.locator('iframe').getAttribute('src'),consumer+'/');
    await page.waitForFunction(()=>states.includes('ready'),null,{timeout:10000});
    const live=await palette(page,'rgb(42, 65, 71)','rgb(223, 197, 176)');
    assert.ok(modules.some(url=>url.startsWith(consumer+'/@vite/client')));
    assert.ok(modules.some(url=>url.startsWith(consumer+'/src/features/mosh/Recommendation.tsx')));
    assert.ok(sockets.some(msg=>msg.includes('"connected"')),'Vite hot updates are connected');
    const prior=await live.evaluate(()=>({...localStorage}));
    const banner=await live.locator('.rec-photo img').getAttribute('src');
    await page.evaluate(()=>Hub.updateConsumerFrame({name:'Updated roaster',primaryColor:'#c45735',secondaryColor:'#81c2d4'}));
    await palette(page,'rgb(196, 87, 53)','rgb(129, 194, 212)');
    assert.deepEqual(await live.evaluate(()=>({...localStorage})),prior);
    assert.equal(await live.locator('.rec-photo img').getAttribute('src'),banner);
    assert.match(await page.locator('iframe').getAttribute('title'),/Updated roaster/);
    await live.getByRole('link',{name:'Shopping List',exact:true}).click();
    await live.waitForURL(consumer+'/shopping-list');
    await live.getByRole('link',{name:'For You',exact:true}).click();
    await live.waitForURL(consumer+'/');
    await palette(page,'rgb(196, 87, 53)','rgb(129, 194, 212)');
    // A full Vite reload recreates the child document. The host resends the unsaved values.
    await live.evaluate(()=>setTimeout(()=>location.reload(),0));
    await live.waitForNavigation({waitUntil:'domcontentloaded'});
    await palette(page,'rgb(196, 87, 53)','rgb(129, 194, 212)');
    await page.route(consumer+'/',r=>r.abort('connectionrefused'));
    await page.evaluate(()=>Hub.retryConsumerFrame());
    await page.waitForFunction(()=>states.at(-1)==='unavailable',null,{timeout:10500});
    await page.unroute(consumer+'/');
    await page.evaluate(()=>Hub.retryConsumerFrame());
    await page.waitForFunction(()=>states.at(-1)==='ready',null,{timeout:10500});
    await palette(page,'rgb(196, 87, 53)','rgb(129, 194, 212)');
  } finally {await browser?.close();await new Promise(resolve=>mock.close(resolve))}
});
